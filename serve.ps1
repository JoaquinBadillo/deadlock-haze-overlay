param(
  [int]$Port = 8765
)

Add-Type -TypeDefinition @"
using System;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

public static class GlobalKeyWatcher {
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    private static readonly object Sync = new object();
    private static volatile bool _running = false;
    private static int _seq = 0;
    private static string _lastKey = "";

    private static readonly int[] KeyCodes = { 0x31, 0x32, 0x34, 0x46 };
    private static readonly string[] KeyNames = { "1", "2", "4", "f" };

    public static void Start() {
        if (_running) return;
        _running = true;
        var t = new Thread(() => {
            var prevDown = new bool[KeyCodes.Length];
            while (_running) {
                for (int i = 0; i < KeyCodes.Length; i++) {
                    bool isDown = (GetAsyncKeyState(KeyCodes[i]) & 0x8000) != 0;
                    if (isDown && !prevDown[i]) {
                        lock (Sync) {
                            _lastKey = KeyNames[i];
                            _seq++;
                            Monitor.PulseAll(Sync);
                        }
                    }
                    prevDown[i] = isDown;
                }
                Thread.Sleep(25);
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    public static void Stop() {
        lock (Sync) {
            _running = false;
            Monitor.PulseAll(Sync);
        }
    }

    public static void HandlePoll(HttpListenerContext ctx) {
        int since = 0;
        int.TryParse(ctx.Request.QueryString["since"], out since);

        Task.Run(() => {
            try {
                int seq;
                string key;
                lock (Sync) {
                    if (_seq <= since && _running) {
                        Monitor.Wait(Sync, 15000);
                    }
                    seq = _seq;
                    key = _lastKey;
                }
                string json = "{\"seq\":" + seq + ",\"key\":\"" + key + "\"}";
                byte[] bytes = Encoding.UTF8.GetBytes(json);
                ctx.Response.ContentType = "application/json; charset=utf-8";
                ctx.Response.AddHeader("Cache-Control", "no-store");
                ctx.Response.ContentLength64 = bytes.Length;
                ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
                ctx.Response.OutputStream.Close();
            } catch {
                try { ctx.Response.Abort(); } catch { }
            }
        });
    }
}
"@

$Root = $PSScriptRoot
$Listener = [System.Net.HttpListener]::new()
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Start()
[GlobalKeyWatcher]::Start()

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.gltf' = 'model/gltf+json'
  '.bin'  = 'application/octet-stream'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.json' = 'application/json'
}

Write-Host "Serving Haze VTuber Overlay at http://localhost:$Port/"
Write-Host "Global hotkeys active (1, 2, 4, F) even when Deadlock is focused. Press Ctrl+C to stop."

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $RelPath = $Context.Request.Url.AbsolutePath.TrimStart('/')

    if ($RelPath -eq 'key-poll') {
      [GlobalKeyWatcher]::HandlePoll($Context)
      continue
    }

    if ([string]::IsNullOrEmpty($RelPath)) { $RelPath = 'index.html' }

    $FilePath = Join-Path $Root ($RelPath -replace '/', '\')
    $FullPath = [System.IO.Path]::GetFullPath($FilePath)

    if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Context.Response.StatusCode = 404
      $Context.Response.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { 'application/octet-stream' }
    $Context.Response.AddHeader('Cache-Control', 'no-cache')

    $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
    $Context.Response.ContentLength64 = $Bytes.Length
    $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Context.Response.OutputStream.Close()
  }
} finally {
  [GlobalKeyWatcher]::Stop()
  $Listener.Stop()
}
