using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

// 水鱼 · 夜宵局 手机版 单文件启动器（无窗口版）
// 双击 → 内嵌服务(默认8124) + Edge --app 手机尺寸独立窗口；手机窗口关闭后自动退出。
// 页面通过 /__hello /__heartbeat /__bye 报到（见 js/ui.js 心跳代码）。
internal static class MobileLauncher
{
    private static HttpListener _listener;
    private static Dictionary<string, string> _resources; // url路径(小写) -> 资源名
    private static string _url;
    private static Mutex _mutex;
    private static readonly string PortFile =
        Path.Combine(Path.GetTempPath(), "waterfish_nightmarket_mobile.port");

    private const int WindowWidth = 430;   // 手机窗口尺寸（含窗口边框）
    private const int WindowHeight = 932;

    // ---- 页面存活跟踪 ----
    private static readonly object _pagesLock = new object();
    private static readonly Dictionary<string, DateTime> _pages = new Dictionary<string, DateTime>();
    private static DateTime? _emptySince;
    private static bool _everHello;
    private static DateTime _lastBeat;
    private static int _port;
    private static readonly DateTime _startedAt = DateTime.UtcNow;

    [STAThread]
    private static void Main()
    {
        bool createdNew;
        _mutex = new Mutex(true, @"Local\WaterFishNightMarketLauncherMobile", out createdNew);
        if (!createdNew)
        {
            string existing = ReadExistingUrl();
            if (existing != null) OpenBrowser(existing);
            return;
        }

        try
        {
            LoadResources();
            StartServerWithRetry();
            File.WriteAllText(PortFile, _url);
        }
        catch (Exception ex)
        {
            MessageBox.Show("启动失败：\n" + ex.Message, "水鱼 · 夜宵局 · 手机版", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        var watchdog = new Thread(Watchdog) { IsBackground = true };
        watchdog.Start();

        OpenBrowser(_url);

        // 无窗口：主线程常驻，手机窗口关闭 → 页面 bye → Watchdog 退出进程
        try { new ManualResetEvent(false).WaitOne(); }
        finally
        {
            try { _listener.Stop(); } catch { }
            try { File.Delete(PortFile); } catch { }
        }
    }

    private static string ReadExistingUrl()
    {
        string url = null;
        try
        {
            url = File.ReadAllText(PortFile).Trim();
            if (!url.StartsWith("http://127.0.0.1:")) url = null;
        }
        catch { }

        // 已有实例可能还在启动：最多等 3 秒探测 /__ping
        if (url != null)
        {
            for (int i = 0; i < 10; i++)
            {
                if (IsAlive(url)) return url;
                Thread.Sleep(300);
            }
        }
        try { File.Delete(PortFile); } catch { } // 陈旧端口文件：删掉，别开一个已经死掉的地址
        return null;
    }

    private static bool IsAlive(string baseUrl)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(baseUrl + "__ping");
            req.Timeout = 600;
            using (var res = (HttpWebResponse)req.GetResponse())
                return (int)res.StatusCode == 204;
        }
        catch { return false; }
    }

    private static void LoadResources()
    {
        var asm = Assembly.GetExecutingAssembly();
        _resources = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in asm.GetManifestResourceNames())
        {
            if (name.StartsWith("game/", StringComparison.Ordinal))
                _resources[name.Substring(5)] = name;
        }
        if (!_resources.ContainsKey("index.html"))
            throw new Exception("内嵌资源缺失（index.html），exe 可能已损坏。");
    }

    private static void StartServerWithRetry()
    {
        // 直接尝试绑定：失败换端口，最多 8 次（避免先探测后启动的竞态）
        Exception last = null;
        for (int attempt = 0; attempt < 8; attempt++)
        {
            int port = attempt == 0 ? 8124 : GetFreePort();
            try
            {
                _listener = new HttpListener();
                _listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
                _listener.Start();
                _url = "http://127.0.0.1:" + port + "/";
                _port = port;
                _listener.BeginGetContext(OnRequest, null);
                return;
            }
            catch (Exception ex)
            {
                last = ex;
                try { if (_listener != null) _listener.Close(); } catch { }
                _listener = null;
            }
        }
        throw last;
    }

    private static int GetFreePort()
    {
        var tcp = new TcpListener(IPAddress.Loopback, 0);
        tcp.Start();
        int p = ((IPEndPoint)tcp.LocalEndpoint).Port;
        tcp.Stop();
        return p;
    }

    private static void OnRequest(IAsyncResult ar)
    {
        HttpListenerContext ctx;
        try { ctx = _listener.EndGetContext(ar); }
        catch { return; }
        try { _listener.BeginGetContext(OnRequest, null); } catch { }

        try
        {
            string path = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath).TrimStart('/');

            // v1.7.2 探测端点：只回应、绝不登记页面。
            // 旧版让无 id 的探测走 TrackPage，会登记一个永远不会 bye 的幽灵页 "?"，
            // 于是关网页后必须等 90 秒超时才退出——这是"删不掉 exe"的根因。
            if (path.StartsWith("__ping"))
            {
                ctx.Response.StatusCode = 204;
                ctx.Response.AddHeader("Cache-Control", "no-cache");
                return;
            }

            // 页面心跳：hello/heartbeat 登记，bye 注销（sendBeacon 为 POST，同样接受）
            if (path.StartsWith("__hello") || path.StartsWith("__heartbeat") || path.StartsWith("__bye"))
            {
                string pageId = ctx.Request.QueryString["id"];
                if (!string.IsNullOrEmpty(pageId)) TrackPage(path, pageId); // 无 id 一律不登记
                ctx.Response.StatusCode = 204;
                ctx.Response.AddHeader("Cache-Control", "no-cache");
                return;
            }

            if (path.Length == 0) path = "index.html";
            if (path.EndsWith("/")) path += "index.html";

            string resName;
            if (_resources.TryGetValue(path, out resName))
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var stream = asm.GetManifestResourceStream(resName))
                {
                    ctx.Response.StatusCode = 200;
                    ctx.Response.ContentType = MimeOf(path);
                    ctx.Response.AddHeader("Cache-Control", "no-cache");
                    ctx.Response.ContentLength64 = stream.Length;
                    stream.CopyTo(ctx.Response.OutputStream);
                }
            }
            else
            {
                ctx.Response.StatusCode = 404;
                var buf = Encoding.UTF8.GetBytes("404 Not Found: " + path);
                ctx.Response.ContentType = "text/plain; charset=utf-8";
                ctx.Response.OutputStream.Write(buf, 0, buf.Length);
            }
        }
        catch { }
        finally
        {
            try { ctx.Response.OutputStream.Close(); } catch { }
        }
    }

    private static void TrackPage(string path, string id)
    {
        if (string.IsNullOrEmpty(id)) id = "?";
        lock (_pagesLock)
        {
            if (path.StartsWith("__bye"))
            {
                _pages.Remove(id);
                if (_pages.Count == 0) _emptySince = DateTime.UtcNow;
            }
            else
            {
                _pages[id] = DateTime.UtcNow;
                _everHello = true;
                _lastBeat = DateTime.UtcNow;
                _emptySince = null;
            }
        }
    }

    private static void Watchdog()
    {
        while (true)
        {
            Thread.Sleep(3000);
            bool exit = false;
            lock (_pagesLock)
            {
                var now = DateTime.UtcNow;
                // 清理 90 秒无心跳的页面（容忍后台标签的定时器节流）
                var dead = new List<string>();
                foreach (var kv in _pages)
                    if ((now - kv.Value).TotalSeconds > 90) dead.Add(kv.Key);
                foreach (var id in dead) _pages.Remove(id);

                if (_pages.Count == 0)
                {
                    if (_emptySince == null) _emptySince = now;
                    // 页面全关（含刷新场景 4 秒宽限，新页面 hello 会取消）→ 退出
                    if (_everHello && (now - _emptySince.Value).TotalSeconds > 4) exit = true;
                    // 浏览器一直没能打开（启动 60 秒无页面报到）→ 不留幽灵进程
                    if (!_everHello && (now - _startedAt).TotalSeconds > 60) exit = true;
                }
                else
                {
                    _emptySince = null;
                    // 快速通道：心跳已停 12 秒且浏览器与本服务的连接全部断开
                    // （浏览器被强杀 / 页面残留在后台）→ 不必等 90 秒超时
                    if (_lastBeat != default(DateTime)
                        && (now - _lastBeat).TotalSeconds > 12
                        && EstablishedClients() == 0) exit = true;
                }
            }
            if (exit)
            {
                // Environment.Exit 不会执行 Main 里的 finally，端口文件必须在这里清掉，
                // 否则下次启动可能读到死地址
                try { File.Delete(PortFile); } catch { }
                Environment.Exit(0);
            }
        }
    }

    /// <summary>当前仍有几个浏览器连接挂在本服务上（-1 表示读不到，不参与退出判断）</summary>
    private static int EstablishedClients()
    {
        try
        {
            int n = 0;
            foreach (var c in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpConnections())
                if (c.LocalEndPoint.Port == _port && c.State == TcpState.Established) n++;
            return n;
        }
        catch { return -1; }
    }

    private static string MimeOf(string path)
    {
        string ext = Path.GetExtension(path).ToLowerInvariant();
        switch (ext)
        {
            case ".html": return "text/html; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".js": return "text/javascript; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".jpg":
            case ".jpeg": return "image/jpeg";
            case ".png": return "image/png";
            case ".gif": return "image/gif";
            case ".svg": return "image/svg+xml";
            case ".webp": return "image/webp";
            case ".ico": return "image/x-icon";
            case ".woff": return "font/woff";
            case ".woff2": return "font/woff2";
            case ".mp3": return "audio/mpeg";
            default: return "application/octet-stream";
        }
    }

    private static string FindEdge()
    {
        string[] candidates = {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                @"Microsoft\Edge\Application\msedge.exe")
        };
        foreach (var c in candidates) if (File.Exists(c)) return c;
        return null;
    }

    private static void OpenBrowser(string url)
    {
        string edge = FindEdge();
        if (edge != null)
        {
            try
            {
                // #mobile 强制移动布局；--app 独立窗口无地址栏/标签栏，像原生手机 App
                var p = Process.Start(new ProcessStartInfo(edge,
                    "--app=" + url + "#mobile --window-size=" + WindowWidth + "," + WindowHeight));
                if (p != null)
                {
                    // Edge 已有实例在跑时会立刻以 0 退出（窗口交给已有进程）；
                    // 非 0 退出说明启动失败（如配置文件被占用），回退默认浏览器
                    if (p.WaitForExit(1500) && p.ExitCode != 0)
                        Process.Start(new ProcessStartInfo(url + "#mobile") { UseShellExecute = true });
                }
                return;
            }
            catch { }
        }
        // 没有 Edge / Edge 起不来：回退默认浏览器（窗口尺寸不可控，布局仍是移动版）
        try { Process.Start(new ProcessStartInfo(url + "#mobile") { UseShellExecute = true }); }
        catch { }
    }
}
