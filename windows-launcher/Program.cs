using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net.Sockets;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace Magi3Launcher
{
    public class LauncherForm : Form
    {
        private const string AppVersion = "1.2.1";
        private const string ResourceName = "payload.zip";
        private const int Port = 3000;

        private readonly string appDir;
        private Label statusLabel;
        private Button openButton;
        private Button exitButton;
        private System.Windows.Forms.Timer pollTimer;
        private Process nodeProcess;
        private readonly object procLock = new object();
        private bool ownServer;
        private volatile bool showingResult;

        private static readonly Color BgColor = Color.FromArgb(8, 8, 8);
        private static readonly Color Orange = Color.FromArgb(255, 165, 0);
        private static readonly Color DimOrange = Color.FromArgb(150, 120, 60);
        private static readonly Color Green = Color.FromArgb(127, 255, 0);
        private static readonly Color Red = Color.FromArgb(230, 60, 60);

        public LauncherForm()
        {
            appDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MAGI-3-App");

            Text = "MAGI-3 三贤人决策系统";
            ClientSize = new Size(520, 320);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgColor;
            ForeColor = Orange;
            Font = new Font("Microsoft YaHei UI", 9.5f);

            Label bigLabel = new Label();
            bigLabel.Text = "MAGI-3";
            bigLabel.Font = new Font("Georgia", 30f, FontStyle.Bold);
            bigLabel.ForeColor = Orange;
            bigLabel.SetBounds(0, 22, 520, 56);
            bigLabel.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(bigLabel);

            Label subLabel = new Label();
            subLabel.Text = "三贤人决策系统 · NERV // CENTRAL DOGMA";
            subLabel.Font = new Font("Microsoft YaHei UI", 8.5f);
            subLabel.ForeColor = DimOrange;
            subLabel.SetBounds(0, 80, 520, 20);
            subLabel.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(subLabel);

            Panel line = new Panel();
            line.BackColor = Color.FromArgb(65, 45, 10);
            line.SetBounds(60, 112, 400, 1);
            Controls.Add(line);

            statusLabel = new Label();
            statusLabel.Text = "正在初始化...";
            statusLabel.Font = new Font("Microsoft YaHei UI", 10.5f);
            statusLabel.ForeColor = Orange;
            statusLabel.SetBounds(30, 128, 460, 72);
            statusLabel.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(statusLabel);

            openButton = new Button();
            openButton.Text = "打开页面";
            openButton.SetBounds(105, 222, 140, 40);
            openButton.FlatStyle = FlatStyle.Flat;
            openButton.FlatAppearance.BorderColor = Orange;
            openButton.FlatAppearance.BorderSize = 1;
            openButton.BackColor = BgColor;
            openButton.ForeColor = Orange;
            openButton.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
            openButton.Enabled = false;
            openButton.Click += delegate { OpenBrowser(); };
            Controls.Add(openButton);

            exitButton = new Button();
            exitButton.Text = "退出";
            exitButton.SetBounds(275, 222, 140, 40);
            exitButton.FlatStyle = FlatStyle.Flat;
            exitButton.FlatAppearance.BorderColor = DimOrange;
            exitButton.FlatAppearance.BorderSize = 1;
            exitButton.BackColor = BgColor;
            exitButton.ForeColor = Orange;
            exitButton.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
            exitButton.Click += delegate { Close(); };
            Controls.Add(exitButton);

            Label hintLabel = new Label();
            hintLabel.Text = "使用期间请保持本窗口开启 · 关闭本窗口即退出程序";
            hintLabel.Font = new Font("Microsoft YaHei UI", 8f);
            hintLabel.ForeColor = DimOrange;
            hintLabel.SetBounds(0, 280, 520, 20);
            hintLabel.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(hintLabel);

            pollTimer = new System.Windows.Forms.Timer();
            pollTimer.Interval = 1500;
            pollTimer.Tick += delegate { PollServer(); };

            AppDomain.CurrentDomain.ProcessExit += delegate { StopServer(); };
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            pollTimer.Start();
            Thread t = new Thread(StartupWork);
            t.IsBackground = true;
            t.Start();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            pollTimer.Stop();
            StopServer();
            base.OnFormClosing(e);
        }

        private void PollServer()
        {
            try
            {
                if (showingResult) return;
                Process p;
                lock (procLock) { p = nodeProcess; }
                if (ownServer && p != null && p.HasExited)
                {
                    showingResult = true;
                    SetStatus("服务已停止，请关闭本窗口后重新启动程序。", Red);
                }
            }
            catch { }
        }

        private void StartupWork()
        {
            try
            {
                PrepareFiles();
                bool alreadyRunning = IsServerUp();
                ownServer = !alreadyRunning;

                if (!alreadyRunning)
                {
                    SetStatus("正在启动 MAGI 三贤人服务...");
                    StartServer();

                    int waited = 0;
                    while (waited < 40000 && !IsServerUp())
                    {
                        if (nodeProcess != null && nodeProcess.HasExited)
                        {
                            SetStatus("服务启动失败，请关闭本窗口后重新启动程序。", Red);
                            return;
                        }
                        Thread.Sleep(200);
                        waited += 200;
                    }
                    if (!IsServerUp())
                    {
                        SetStatus("启动超时，请点击「打开页面」重试，或关闭后重新启动程序。", Red);
                        return;
                    }
                }

                if (IsDisposed) return;
                SetStatus(alreadyRunning
                    ? "检测到 MAGI-3 已在运行，已为你打开页面。"
                    : "系统就绪 · 已为你打开浏览器，请开始使用。", Green);
                EnableOpenButton();
                OpenBrowser();
            }
            catch (Exception ex)
            {
                SetStatus("启动失败：" + ex.Message, Red);
            }
        }

        private void PrepareFiles()
        {
            string marker = Path.Combine(appDir, "app-version.txt");
            if (File.Exists(marker))
            {
                try
                {
                    if (File.ReadAllText(marker).Trim() == AppVersion) return;
                }
                catch { }
            }

            SetStatus("首次启动，正在准备程序文件（约需几秒）...");
            // Clear old program files, but keep the user's own data (API config + history)
            try
            {
                if (Directory.Exists(appDir))
                {
                    foreach (string entry in Directory.GetFileSystemEntries(appDir))
                    {
                        string name = Path.GetFileName(entry);
                        if (name == "magi-config.json" || name == "magi-history.json") continue;
                        try
                        {
                            if (Directory.Exists(entry)) Directory.Delete(entry, true);
                            else File.Delete(entry);
                        }
                        catch { }
                    }
                }
            }
            catch { }
            Directory.CreateDirectory(appDir);

            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName))
            {
                if (s == null) throw new Exception("程序载荷缺失，请重新下载。");
                using (ZipArchive za = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in za.Entries)
                    {
                        string name = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        string dest = Path.Combine(appDir, name);
                        if (entry.FullName.EndsWith("/"))
                        {
                            Directory.CreateDirectory(dest);
                            continue;
                        }
                        string dir = Path.GetDirectoryName(dest);
                        if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                        using (Stream input = entry.Open())
                        using (FileStream output = File.Create(dest))
                        {
                            input.CopyTo(output);
                        }
                    }
                }
            }
            File.WriteAllText(marker, AppVersion);
        }

        private void StartServer()
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = Path.Combine(appDir, "node.exe");
            psi.Arguments = "\"server.js\"";
            psi.WorkingDirectory = appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.EnvironmentVariables["HOSTNAME"] = "127.0.0.1";
            psi.EnvironmentVariables["PORT"] = Port.ToString();

            Process p = new Process();
            p.StartInfo = psi;
            p.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args) { };
            p.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args) { };
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            // Publish only after the process is fully started (avoid HasExited on an unstarted Process)
            lock (procLock) { nodeProcess = p; }
        }

        private void StopServer()
        {
            try
            {
                Process p;
                lock (procLock) { p = nodeProcess; nodeProcess = null; }
                if (p != null && !p.HasExited) p.Kill();
            }
            catch { }
        }

        private static bool IsServerUp()
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect("127.0.0.1", Port, null, null);
                    bool ok = ar.AsyncWaitHandle.WaitOne(300);
                    if (!ok) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        private void OpenBrowser()
        {
            string url = "http://localhost:" + Port;
            // 1) Launch a known browser directly with autoplay allowed,
            //    so boot self-check sounds can play without a prior click.
            string[] candidates = new string[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                try
                {
                    if (File.Exists(candidates[i]))
                    {
                        Process.Start(candidates[i], "--autoplay-policy=no-user-gesture-required \"" + url + "\"");
                        return;
                    }
                }
                catch { }
            }

            // 2) Let Windows open the default browser
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(url);
                psi.UseShellExecute = true;
                Process.Start(psi);
                return;
            }
            catch { }

            // 3) Classic URL protocol handler
            try { Process.Start("rundll32.exe", "url.dll,FileProtocolHandler " + url); return; }
            catch { }

            // 4) cmd fallback (hidden)
            try
            {
                ProcessStartInfo cpsi = new ProcessStartInfo("cmd.exe", "/c start \"\" \"" + url + "\"");
                cpsi.UseShellExecute = false;
                cpsi.CreateNoWindow = true;
                Process.Start(cpsi);
            }
            catch { }
        }

        private void SetStatus(string text, Color? color)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    statusLabel.Text = text;
                    if (color.HasValue) statusLabel.ForeColor = color.Value;
                });
            }
            catch { }
        }

        private void SetStatus(string text)
        {
            SetStatus(text, null);
        }

        private void EnableOpenButton()
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke((Action)delegate { openButton.Enabled = true; });
            }
            catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs args)
            {
                MessageBox.Show("程序遇到错误：" + args.Exception.Message, "MAGI-3",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            };
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
        }
    }
}
