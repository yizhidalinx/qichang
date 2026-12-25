# 运行与部署

公开版默认使用 `touristappid`、`demo: true` 和空的 `cloudEnv`。体验清单、校园演示和本机查询时，无需云账号或模型密钥。以下命令均在含 `project.config.json` 的工程根目录执行。

## 本机体验

1. 用微信开发者工具导入工程根目录并编译。前端已包含资源，无需构建 npm。进入「校园生活 → 切换身份」可切换演示角色。请使用虚构资料。
2. 想体验电脑联动时，安装 Node.js 22.13 或更高版本，运行 `npm run campus:demo`，保留终端并打开 [本机后台](http://127.0.0.1:8791/)。
3. 在开发者工具模拟器中进入「校园生活 → 切换身份 → 连接本机电脑后台」。若已显示「电脑联动」，直接使用即可。模拟器首次进入会尝试连接本机服务，并记住所选模式。单机数据保存在小程序存储中，电脑演示数据保存在 `local/campus-demo.sqlite`，两者相互独立。

## 测试

根目录的两项检查只需要 Node.js 和 npm，无需安装云函数依赖。

```sh
npm test
npm run verify
```

第一项运行自动化测试，部分用例会启动本机临时服务。第二项检查脚本语法、页面、资源和事件绑定。若要同时编译 WXML 和 WXSS，请将环境变量 `WECHAT_COMPILERS` 指向含 `wcc.exe` 和 `wcsc.exe` 的目录。显示 `SKIP` 表示对应编译未执行。真机登录、订阅送达和模型调用需在自己的环境单独验证。

## 配置微信云开发

在私有工作副本中，将 `project.config.json` 和 `cloudfunctions/qichangAI/binding.json` 的 `appid` 都换成自己的小程序 AppID。在 `miniprogram/core/campus-config.js` 中填入关联环境的 `cloudEnv`，将 `demo` 设为 `false`，保留 `functionName: 'qichangCampus'`，重新编译。AI 共用该环境。

下列命令只生成部署文件。每次都将 **`local/deploy/` 下对应的函数目录** 部署到同一云环境，函数名与目录名一致，入口为 `index.main`，选择云端安装依赖。直接上传 `cloudfunctions/` 源目录会缺少校园共享模块或部署配置。请勿将 `local/` 提交到仓库或放进公开压缩包。

### 1. 校园服务与首位管理员

在云数据库创建 `qichang_campus` 集合，仅允许服务端读写。新环境首次运行 `npm run campus:stage -- --first`，部署 `qichangCampus`。此命令生成私有部署配置和一份有效期为 **1 小时** 的初始化凭证。

使用拟绑定的管理员微信登录开发者工具，进入「校园生活」以初始化云环境。在自己的小程序调试控制台执行下列调用。将占位文本替换为本机 `local/claim-args.json` 数组中的第一个字符串，勿把凭证写进源码、截图或日志。

```js
wx.cloud.callFunction({
  name: 'qichangCampus',
  data: {
    client: 'mini',
    action: 'setupOwner',
    payload: { proof: '替换为本机一次性凭证' }
  }
}).then(({ result }) => console.log(result.ok, result.error || ''))
```

返回 `true` 后刷新校园页面，确认显示管理员入口。绑定只执行一次。更新时保留并安全备份原有 `local/deploy/qichangCampus/deployment.json`，运行 `npm run campus:stage` 后重新部署。更换加密密钥会使已有记录无法读取。

### 2. 订阅提醒（可选）

先完成校园服务配置，再运行 `npm run reminder:stage`，部署 `qichangReminder`。保留其私有 `deployment.json`。按暂存的 `config.json` 配置 `subscribeMessage.getTemplateList`、`subscribeMessage.send` 权限及唯一的每分钟定时触发器，触发器名称须与生成的配置一致。

在小程序「我的模板」中选择类目允许的上课、考试或活动一次性提醒模板，至少包含名称和开始时间，建议包含地点。匹配规则见 `cloudfunctions/qichangReminder/templates.js`。用户需在对应详情页逐次授权。没有匹配模板的类型无法发送微信提醒。

### 3. 云端 AI（可选）

运行 `npm run ai:stage`，部署 `qichangAI`。仅在该云函数的环境变量中配置 `DEEPSEEK_API_KEY`，建议超时设为 25 秒。若另设 `QICHANG_APPID`，其值须与 `binding.json` 一致。用公开示例在助手中先进行本机查询，再确认所选材料并测试云端回答。

## 电脑后台直连与配对

1. 停止占用 8791 端口的演示服务。将 `tools/campus-gateway.rego` 中的 `qichang-example` 换成自己的环境 ID。按这份规则配置网关，仅开放目标主机上 `POST /v1/functions/qichangCampus` 的对应调用，并核对该函数的调用权限。保留数据库的服务端访问限制。
2. 将该环境的客户端 Publishable Key 配置到 `QICHANG_PUBLISHABLE_KEY`，或单行存放于 `local/cloud-public.key`。请勿填入服务端密钥。
3. 运行 `npm run campus:check`。它会访问云函数，预期结果为「直连成功，云函数已拒绝未配对的数据请求」。通过后运行 `npm run campus`，打开 [本机后台](http://127.0.0.1:8791/)。Windows 也可双击 `start-campus.cmd` 完成检查与启动。
4. 管理员或已认证的社团负责人进入「校园生活 → 电脑后台配对 → 生成一次性配对码」，在本人电脑上输入。配对码 2 分钟内有效，网页会话最长 8 小时。重新配对会撤销同一身份的旧会话。

## 费用与使用边界

云函数、数据库、网关和模型调用可能消耗额度或产生费用。提醒触发器持续开启时每天约运行 1,440 次，停用提醒时可关闭该触发器。请按各服务的实际用量设置预算提醒。

校园数据按单校小规模演示设计，身份由管理员人工审核。演示数据不会自动迁移到云端。云端 AI 会将确认提交的资料、照片或语音交给模型服务处理，演示时请使用公开或虚构内容。
