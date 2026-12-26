export const sdkExtensions = {
  'Node.js': 'mjs', Python: 'py', 'cURL': 'sh', 'C#': 'cs', 'VB.NET': 'vb', Java: 'java',
  'Kotlin / Android': 'kt', PHP: 'php', Dart: 'dart', 'C++': 'cpp', Delphi: 'dpr', Lua: 'lua',
}

export function sdkExamples(base, appId) {
  const endpoint = JSON.stringify(base)
  const app = JSON.stringify(appId)
  const pascalBase = "'" + base.replaceAll("'", "''") + "'"
  const pascalApp = "'" + appId.replaceAll("'", "''") + "'"
  const shBase = "'" + base.replaceAll("'", "'\\''") + "'"
  const shApp = "'" + appId.replaceAll("'", "'\\''") + "'"
  return {
    'Node.js': () => `async function request(route, token, body) {
  const response = await fetch(${endpoint} + route, {
    method: "POST",
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("License API: " + response.status);
  return response.json();
}

const { APP_SECRET, LICENSE_KEY, DEVICE_ID, APP_VERSION } = process.env;
const { token } = await request("sign-in", APP_SECRET, {
  appId: ${app}, key: LICENSE_KEY, deviceId: DEVICE_ID, version: APP_VERSION,
});
await request("heartbeat", token);
await request("end", token);`,
    Python: () => `import json
from os import environ
from urllib.request import Request, urlopen

def request(route, token, body=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    data = json.dumps(body).encode() if body is not None else None
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = Request(${endpoint} + route, data, headers, method="POST")
    with urlopen(req, timeout=10) as response:
        return json.load(response)

login = request("sign-in", environ.get("APP_SECRET"), {
    "appId": ${app}, "key": environ["LICENSE_KEY"],
    "deviceId": environ["DEVICE_ID"], "version": environ["APP_VERSION"],
})
request("heartbeat", login["token"])
request("end", login["token"])`,
    'cURL': () => `#!/usr/bin/env bash
# Requires jq.
set -euo pipefail

base=${shBase}
request() {
  local route="$1" token="$2"
  shift 2
  local headers=()
  if [[ -n "$token" ]]; then headers=(-H "Authorization: Bearer $token"); fi
  curl -fsS --max-time 10 -X POST "\${base}\${route}" "\${headers[@]}" "$@"
}

body=$(jq -nc --arg appId ${shApp} \\
  '{ $appId, key: env.LICENSE_KEY, deviceId: env.DEVICE_ID, version: env.APP_VERSION }')
login=$(request sign-in "\${APP_SECRET:-}" -H "Content-Type: application/json" --data "$body")
token=$(jq -er '.token | strings | select(length > 0)' <<< "$login")
request heartbeat "$token" >/dev/null
request end "$token" >/dev/null`,
    'C#': () => `// .NET 8
using System.Net.Http.Json;
using System.Text.Json.Nodes;

using var http = new HttpClient { BaseAddress = new Uri(${endpoint}) };
async Task<JsonNode> Request(string route, string? token, object? body = null) {
    using var request = new HttpRequestMessage(HttpMethod.Post, route);
    if (!string.IsNullOrEmpty(token)) request.Headers.Authorization = new("Bearer", token);
    request.Content = JsonContent.Create(body ?? new { });
    using var response = await http.SendAsync(request);
    var result = await response.Content.ReadFromJsonAsync<JsonNode>();
    if (!response.IsSuccessStatusCode) throw new InvalidOperationException((string?)result?["error"]);
    return result ?? throw new InvalidOperationException("Missing response");
}
var login = await Request("sign-in", Environment.GetEnvironmentVariable("APP_SECRET"), new {
    appId = ${app}, key = Environment.GetEnvironmentVariable("LICENSE_KEY"),
    deviceId = Environment.GetEnvironmentVariable("DEVICE_ID"), version = Environment.GetEnvironmentVariable("APP_VERSION")
});
var token = (string?)login["token"];
await Request("heartbeat", token);
await Request("end", token);`,
    'VB.NET': () => `' .NET 8
Imports System.Net.Http
Imports System.Net.Http.Headers
Imports System.Net.Http.Json
Imports System.Text.Json.Nodes

Module LicenseClient
    Private ReadOnly Client As New HttpClient With {.BaseAddress = New Uri(${endpoint})}
    Private Async Function SendAsync(route As String, token As String, body As Object) As Task(Of JsonNode)
        Using request As New HttpRequestMessage(HttpMethod.Post, route)
            If Not String.IsNullOrEmpty(token) Then request.Headers.Authorization = New AuthenticationHeaderValue("Bearer", token)
            request.Content = JsonContent.Create(body)
            Using response = Await Client.SendAsync(request)
                response.EnsureSuccessStatusCode()
                Return Await response.Content.ReadFromJsonAsync(Of JsonNode)()
            End Using
        End Using
    End Function
    Sub Main()
        Run().GetAwaiter().GetResult()
    End Sub
    Private Async Function Run() As Task
        Dim login = Await SendAsync("sign-in", Environment.GetEnvironmentVariable("APP_SECRET"), New With {
            .appId = ${app}, .key = Environment.GetEnvironmentVariable("LICENSE_KEY"),
            .deviceId = Environment.GetEnvironmentVariable("DEVICE_ID"),
            .version = Environment.GetEnvironmentVariable("APP_VERSION")})
        Dim token = login("token").GetValue(Of String)()
        Await SendAsync("heartbeat", token, New Object())
        Await SendAsync("end", token, New Object())
    End Function
End Module`,
    Java: () => `// Java 17 with com.google.code.gson:gson
import java.net.URI;
import java.net.http.*;
import java.util.Map;
import com.google.gson.*;

public class LicenseClient {
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson JSON = new Gson();
  static JsonObject request(String route, String token, Map<String, ?> payload) throws Exception {
    var builder = HttpRequest.newBuilder(URI.create(${endpoint} + route))
      .header("Content-Type", "application/json")
      .POST(HttpRequest.BodyPublishers.ofString(JSON.toJson(payload)));
    if (token != null && !token.isBlank()) builder.header("Authorization", "Bearer " + token);
    var response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    if (response.statusCode() >= 400) throw new IllegalStateException("License API denied the request");
    return JsonParser.parseString(response.body()).getAsJsonObject();
  }
  public static void main(String[] args) throws Exception {
    var login = request("sign-in", System.getenv("APP_SECRET"), Map.of(
      "appId", ${app}, "key", System.getenv("LICENSE_KEY"),
      "deviceId", System.getenv("DEVICE_ID"), "version", System.getenv("APP_VERSION")));
    var token = login.get("token").getAsString();
    request("heartbeat", token, Map.of());
    request("end", token, Map.of());
  }
}`,
    'Kotlin / Android': () => `// Android: add INTERNET permission and run on a background dispatcher.
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

fun request(route: String, token: String?, payload: JSONObject = JSONObject()): JSONObject {
    val connection = URL(${endpoint} + route).openConnection() as HttpURLConnection
    try {
        connection.requestMethod = "POST"
        connection.connectTimeout = 10000
        connection.readTimeout = 10000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        if (!token.isNullOrBlank()) connection.setRequestProperty("Authorization", "Bearer " + token)
        connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
        check(connection.responseCode in 200..299) { "License API denied the request" }
        return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
    } finally { connection.disconnect() }
}

fun signIn(licenseKey: String, deviceId: String, appSecret: String?, version: String): String {
    val login = request("sign-in", appSecret, JSONObject()
        .put("appId", ${app}).put("key", licenseKey).put("deviceId", deviceId).put("version", version))
    return login.getString("token")
}
fun heartbeat(token: String) { request("heartbeat", token) }
fun endSession(token: String) { request("end", token) }`,
    PHP: () => `<?php
// PHP 8 with ext-curl
function license_request(string $route, ?string $token, array $payload = []): array {
    $handle = curl_init(${endpoint} . $route);
    $headers = ['Content-Type: application/json'];
    if ($token) $headers[] = 'Authorization: Bearer ' . $token;
    curl_setopt_array($handle, [
        CURLOPT_POST => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10, CURLOPT_POSTFIELDS => json_encode((object)$payload, JSON_THROW_ON_ERROR),
    ]);
    $raw = curl_exec($handle);
    $status = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    if ($raw === false || $status < 200 || $status >= 300) throw new RuntimeException('License API denied the request');
    return json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
}
$login = license_request('sign-in', getenv('APP_SECRET') ?: null, [
    'appId' => ${app}, 'key' => getenv('LICENSE_KEY'), 'deviceId' => getenv('DEVICE_ID'), 'version' => getenv('APP_VERSION'),
]);
$session = $login['token'];
license_request('heartbeat', $session);
license_request('end', $session);`,
    Dart: () => `import 'dart:convert';
import 'dart:io';

final http = HttpClient()..connectionTimeout = Duration(seconds: 10);
Future<Map<String, dynamic>> request(String route, String? token, [Map<String, Object?> body = const {}]) async {
  final req = await http.postUrl(Uri.parse(${endpoint} + route));
  req.headers.contentType = ContentType.json;
  if (token != null && token.isNotEmpty) req.headers.set('authorization', 'Bearer ' + token);
  req.write(jsonEncode(body));
  final response = await req.close();
  final responseBody = await utf8.decoder.bind(response).join();
  if (response.statusCode >= 400) throw HttpException('License API denied the request');
  return jsonDecode(responseBody) as Map<String, dynamic>;
}
Future<void> main() async {
  try {
    final login = await request('sign-in', Platform.environment['APP_SECRET'], {
      'appId': ${app}, 'key': Platform.environment['LICENSE_KEY'],
      'deviceId': Platform.environment['DEVICE_ID'], 'version': Platform.environment['APP_VERSION'],
    });
    final token = login['token'] as String;
    await request('heartbeat', token);
    await request('end', token);
  } finally { http.close(); }
}`,
    'C++': () => `// C++17 with libcurl and nlohmann/json
#include <curl/curl.h>
#include <nlohmann/json.hpp>
#include <cstdlib>
#include <stdexcept>
#include <string>
using Json = nlohmann::json;
size_t receive(char* ptr, size_t size, size_t count, void* output) {
  static_cast<std::string*>(output)->append(ptr, size * count);
  return size * count;
}
Json request(const std::string& route, const std::string& token, Json body = Json::object()) {
  auto* curl = curl_easy_init();
  if (!curl) throw std::runtime_error("Unable to initialize HTTP");
  std::string url = std::string(${endpoint}) + route, payload = body.dump(), response;
  auto* headers = curl_slist_append(nullptr, "Content-Type: application/json");
  if (!token.empty()) headers = curl_slist_append(headers, ("Authorization: Bearer " + token).c_str());
  curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
  curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
  curl_easy_setopt(curl, CURLOPT_POSTFIELDS, payload.c_str());
  curl_easy_setopt(curl, CURLOPT_TIMEOUT, 10L);
  curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, receive);
  curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);
  auto result = curl_easy_perform(curl);
  long status = 0; curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
  curl_slist_free_all(headers); curl_easy_cleanup(curl);
  if (result != CURLE_OK || status < 200 || status >= 300) throw std::runtime_error("License request denied");
  return Json::parse(response);
}
int main() {
  curl_global_init(CURL_GLOBAL_DEFAULT);
  const char* key = std::getenv("LICENSE_KEY");
  const char* deviceId = std::getenv("DEVICE_ID");
  const char* version = std::getenv("APP_VERSION");
  if (!key || !deviceId || !version) throw std::runtime_error("Set LICENSE_KEY, DEVICE_ID and APP_VERSION");
  const char* secret = std::getenv("APP_SECRET");
  auto login = request("sign-in", secret ? secret : "", {
    {"appId", ${app}}, {"key", key}, {"deviceId", deviceId}, {"version", version}
  });
  auto token = login.at("token").get<std::string>();
  request("heartbeat", token);
  request("end", token);
  curl_global_cleanup();
}`,
    Delphi: () => `program LicenseClient;
{$APPTYPE CONSOLE}
uses System.SysUtils, System.Classes, System.JSON, System.Net.HttpClient, System.Net.URLClient;
const Base = ${pascalBase};
function Send(const Route, Token, Payload: string): TJSONObject;
var Client: THTTPClient; Body: TStringStream; Headers: TNetHeaders; Reply: IHTTPResponse;
begin
  Client := THTTPClient.Create;
  Body := TStringStream.Create(Payload, TEncoding.UTF8);
  try
    SetLength(Headers, 1);
    Headers[0] := TNameValuePair.Create('Content-Type', 'application/json');
    if Token <> '' then begin
      SetLength(Headers, 2);
      Headers[1] := TNameValuePair.Create('Authorization', 'Bearer ' + Token);
    end;
    Reply := Client.Post(Base + Route, Body, nil, Headers);
    if (Reply.StatusCode < 200) or (Reply.StatusCode > 299) then
      raise Exception.Create('License API denied the request');
    Result := TJSONObject.ParseJSONValue(Reply.ContentAsString(TEncoding.UTF8)) as TJSONObject;
  finally
    Body.Free;
    Client.Free;
  end;
end;
var Body, Login, Reply: TJSONObject; Token: string;
begin
  Body := TJSONObject.Create;
  try
    Body.AddPair('appId', ${pascalApp});
    Body.AddPair('key', GetEnvironmentVariable('LICENSE_KEY'));
    Body.AddPair('deviceId', GetEnvironmentVariable('DEVICE_ID'));
    Body.AddPair('version', GetEnvironmentVariable('APP_VERSION'));
    Login := Send('sign-in', GetEnvironmentVariable('APP_SECRET'), Body.ToJSON);
    try Token := Login.GetValue<string>('token'); finally Login.Free; end;
    Reply := Send('heartbeat', Token, '{}'); Reply.Free;
    Reply := Send('end', Token, '{}'); Reply.Free;
  finally Body.Free; end;
end.`,
    Lua: () => `-- Requires LuaSec, LuaSocket and dkjson. Configure SSL_CERT_FILE to a trusted CA bundle.
local https, ltn12, json = require("ssl.https"), require("ltn12"), require("dkjson")
local ca_file = assert(os.getenv("SSL_CERT_FILE"), "Set SSL_CERT_FILE to a trusted CA bundle")
local base = ${endpoint}
local function request(route, token, payload)
  local body, parts = json.encode(payload or setmetatable({}, {__jsontype = "object"})), {}
  local headers = { ["Content-Type"] = "application/json", ["Content-Length"] = #body }
  if token and token ~= "" then headers.Authorization = "Bearer " .. token end
  local result, code = https.request {
    url = base .. route, method = "POST", headers = headers, redirect = false,
    protocol = "any", verify = "peer", cafile = ca_file, options = "all",
    source = ltn12.source.string(body), sink = ltn12.sink.table(parts)
  }
  if not result or type(code) ~= "number" or code < 200 or code >= 300 then error("License API denied the request") end
  return assert(json.decode(table.concat(parts)))
end
local login = request("sign-in", os.getenv("APP_SECRET"), {
  appId = ${app}, key = os.getenv("LICENSE_KEY"), deviceId = os.getenv("DEVICE_ID"), version = os.getenv("APP_VERSION")
})
request("heartbeat", login.token)
request("end", login.token)`,
  }
}
