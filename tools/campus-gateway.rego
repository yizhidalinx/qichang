package authz.user

allow if {
    input.request.host == "qichang-example.api.tcloudbasegateway.com"
    input.subject.auth_type in {"anonymous", "anon"}
    input.request.method == "POST"
    input.request.path == "/v1/functions/qichangCampus"
}
