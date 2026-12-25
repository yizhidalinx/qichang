// 仅关联公开环境 ID。服务端凭据由 qichangAI 管理。
const env = require('./campus-config').cloudEnv
module.exports = { provider: 'DeepSeek', env, copilotEnv: env, copilotKinds: ['ask', 'draft', 'voice', 'image'] }
