param(
    [string]$Path = "/api/health",
    [string]$Method = "GET",
    [string]$Body = ""
)
$url = "https://api.aivis.biz$Path"
try {
    if ($Method -eq "GET") {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing
        Write-Output "STATUS: $($r.StatusCode)"
    } else {
        $headers = @{"Content-Type" = "application/json"}
        $r = Invoke-WebRequest -Uri $url -Method $Method -Headers $headers -Body $Body -UseBasicParsing
        Write-Output "STATUS: $($r.StatusCode)"
        Write-Output "BODY: $($r.Content.Substring(0, [Math]::Min(300, $r.Content.Length)))"
    }
} catch {
    $resp = $_.Exception.Response
    if ($resp) {
        Write-Output "STATUS: $($resp.StatusCode)"
        Write-Output "STREAM: $($resp.StatusDescription)"
    } else {
        Write-Output "ERR: $($_.Exception.Message)"
    }
}
