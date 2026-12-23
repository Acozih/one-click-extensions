# One Click iTec + iCheck Bridge (Windows)
# Zero-install: Windows PowerShell 5.1 + .NET WinForms + UIAutomation + Local HTTP Server
# - Global Hotkeys: F9 or Ctrl+Shift+F (Stock search in "View Stock by Last Cost")
# - Local Web Bridge: http://127.0.0.1:18999/ (iCheck V3 <-> iTec "Sell Bill View" & "View Stock")

[CmdletBinding()]
param(
    [switch]$Silent
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Web.Extensions

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$icheckHtmlPath = Join-Path $scriptDir 'iCheck.html'
$bridgePort = 18999
$bridgeUrl = "http://127.0.0.1:$bridgePort/"

$csharpCode = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

public class SellBillSummary
{
    public int index { get; set; }
    public string docNo { get; set; }
    public string docDate { get; set; }
    public string totalPrice { get; set; }
    public string branch { get; set; }
    public string customerCode { get; set; }
    public string customerName { get; set; }
}

public class StockItemSummary
{
    public string name { get; set; }
    public string number { get; set; }
    public string setPrice { get; set; }
    public string minPrice { get; set; }
}

public class StockSearchResult
{
    public bool ok { get; set; }
    public string message { get; set; }
    public string query { get; set; }
    public string branchName { get; set; }
    public List<StockItemSummary> items { get; set; }
}

public class SellBillResult
{
    public bool ok { get; set; }
    public string error { get; set; }
    public string query { get; set; }
    public string customerLabel { get; set; }
    public string productsText { get; set; }
    public string paymentText { get; set; }
    public int selectedBillIndex { get; set; }
    public List<SellBillSummary> bills { get; set; }
}

public class WindowStatusSummary
{
    public bool hasStockWindow { get; set; }
    public bool hasSellBillWindow { get; set; }
    public string summary { get; set; }
}

public static class ITecNative
{
    public const int WM_HOTKEY = 0x0312;
    public const uint MOD_ALT = 0x0001;
    public const uint MOD_CONTROL = 0x0002;
    public const uint MOD_SHIFT = 0x0004;
    public const uint MOD_NOREPEAT = 0x4000;

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const byte VK_SHIFT = 0x10;
    private const byte VK_CONTROL = 0x11;
    private const byte VK_MENU = 0x12;
    private const byte VK_RETURN = 0x0D;
    private const byte VK_DOWN = 0x28;
    private const byte VK_HOME = 0x24;
    private const int SW_RESTORE = 9;

    public static void WaitForModifiersReleased(int maxWaitMs = 450)
    {
        int waited = 0;
        while (waited < maxWaitMs)
        {
            bool ctrl = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
            bool shift = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
            bool alt = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0;
            if (!ctrl && !shift && !alt) break;
            Thread.Sleep(15);
            waited += 15;
        }
    }

    public static void SendCtrlKey(byte vk)
    {
        keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }

    public static void SendSingleKey(byte vk)
    {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }

    public static void ClickPoint(int x, int y)
    {
        SetCursorPos(x, y);
        Thread.Sleep(15);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }

    // แคช element ของหน้าต่าง iTec เพื่อไม่ต้องสแกน UIA tree ซ้ำทุกรอบ (เร็วขึ้น 3-5 เท่า)
    private static int cachedStockHwnd = 0;
    private static AutomationElement cachedStockProdEdit = null;
    private static AutomationElement cachedStockBranchEdit = null;
    private static AutomationElement cachedStockBranchNameEl = null;
    private static AutomationElement cachedStockCatEdit = null;
    private static AutomationElement cachedStockSearchBtn = null;

    private static int cachedBillHwnd = 0;
    private static AutomationElement cachedBillCusEdit = null;
    private static AutomationElement cachedBillBranchEdit = null;
    private static AutomationElement cachedBillSearchBtn = null;
    private static AutomationElement cachedBillPayLbl = null;

    private static bool IsElementAlive(AutomationElement el)
    {
        if (el == null) return false;
        try { return IsValidRect(el.Current.BoundingRectangle); } catch { return false; }
    }

    private static bool IsValidRect(System.Windows.Rect r)
    {
        return !r.IsEmpty && r.Width > 2 && r.Height > 2 && !double.IsInfinity(r.X) && !double.IsInfinity(r.Y);
    }

    private static void FocusWindow(AutomationElement win)
    {
        if (win == null) return;
        try
        {
            IntPtr hwnd = new IntPtr(win.Current.NativeWindowHandle);
            if (hwnd != IntPtr.Zero)
            {
                if (IsIconic(hwnd)) ShowWindowAsync(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
                Thread.Sleep(55);
            }
        }
        catch { }
    }

    public static AutomationElement FindStockWindow()
    {
        var root = AutomationElement.RootElement;
        if (root == null) return null;

        var windows = root.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window));
        foreach (AutomationElement win in windows)
        {
            string name = "";
            try { name = win.Current.Name ?? ""; } catch { continue; }
            if (name.IndexOf("View Stock by Last Cost", StringComparison.OrdinalIgnoreCase) >= 0 ||
                name.IndexOf("รายงานสินค้าคงคลัง", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return win;
            }
        }
        return null;
    }

    public static AutomationElement FindSellBillWindow()
    {
        var root = AutomationElement.RootElement;
        if (root == null) return null;

        var windows = root.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window));
        foreach (AutomationElement win in windows)
        {
            string name = "";
            try { name = win.Current.Name ?? ""; } catch { continue; }
            if (name.IndexOf("Sell Bill View", StringComparison.OrdinalIgnoreCase) >= 0 ||
                name.IndexOf("แสดงรายการขายสินค้าแบบบิล", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return win;
            }
        }
        return null;
    }

    private static AutomationElement FindLabelElement(AutomationElement win, string labelText)
    {
        var all = win.FindAll(TreeScope.Descendants, new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Pane),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Custom)
        ));
        AutomationElement fallback = null;
        foreach (AutomationElement el in all)
        {
            string nm = "";
            try { nm = (el.Current.Name ?? "").Trim(); } catch { continue; }
            if (string.IsNullOrEmpty(nm)) continue;
            string clean = nm.Replace("&", "").Trim();
            if (clean.Equals(labelText, StringComparison.OrdinalIgnoreCase))
            {
                try { if (IsValidRect(el.Current.BoundingRectangle)) return el; } catch { }
            }
            else if (fallback == null && clean.IndexOf(labelText, StringComparison.OrdinalIgnoreCase) >= 0 && clean.Length <= labelText.Length + 6)
            {
                try { if (IsValidRect(el.Current.BoundingRectangle)) fallback = el; } catch { }
            }
        }
        return fallback;
    }

    private static AutomationElement FindEditRightOfLabel(AutomationElement win, string labelText, double maxRightDelta = 260)
    {
        var lbl = FindLabelElement(win, labelText);
        if (lbl == null) return null;
        var lr = lbl.Current.BoundingRectangle;
        double lblMidY = lr.Top + (lr.Height / 2.0);

        var edits = win.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
        AutomationElement best = null;
        double bestDist = double.MaxValue;

        foreach (AutomationElement ed in edits)
        {
            System.Windows.Rect er;
            try
            {
                if (!ed.Current.IsEnabled) continue;
                er = ed.Current.BoundingRectangle;
            }
            catch { continue; }
            if (!IsValidRect(er)) continue;

            double edMidY = er.Top + (er.Height / 2.0);
            if (Math.Abs(edMidY - lblMidY) > 18) continue;
            if (er.Left < lr.Right - 8) continue;
            double dx = er.Left - lr.Right;
            if (dx > maxRightDelta) continue;

            if (dx < bestDist)
            {
                bestDist = dx;
                best = ed;
            }
        }
        return best;
    }

    private static AutomationElement FindSearchButton(AutomationElement win)
    {
        var candidates = win.FindAll(TreeScope.Descendants, new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Pane),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text)
        ));
        AutomationElement best = null;
        double bestRight = -1;
        foreach (AutomationElement el in candidates)
        {
            string nm = "";
            System.Windows.Rect r;
            try
            {
                nm = (el.Current.Name ?? "").Replace("&", "").Trim();
                r = el.Current.BoundingRectangle;
            }
            catch { continue; }
            if (!nm.Equals("Search", StringComparison.OrdinalIgnoreCase)) continue;
            if (!IsValidRect(r)) continue;
            if (r.Right > bestRight)
            {
                bestRight = r.Right;
                best = el;
            }
        }
        return best;
    }

    private static void InvokeSearch(AutomationElement win, AutomationElement cachedBtn = null)
    {
        var searchBtn = IsElementAlive(cachedBtn) ? cachedBtn : FindSearchButton(win);
        if (searchBtn != null)
        {
            bool invoked = false;
            try
            {
                object invObj;
                if (searchBtn.TryGetCurrentPattern(InvokePattern.Pattern, out invObj))
                {
                    ((InvokePattern)invObj).Invoke();
                    invoked = true;
                }
            }
            catch { }

            if (!invoked)
            {
                var sr = searchBtn.Current.BoundingRectangle;
                if (IsValidRect(sr))
                {
                    ClickPoint((int)(sr.Left + sr.Width / 2.0), (int)(sr.Top + sr.Height / 2.0));
                }
            }
        }
        else
        {
            SendKeys.SendWait("%s");
        }
    }

    private static bool SetEditValue(AutomationElement editEl, string text)
    {
        if (editEl == null) return false;
        try
        {
            object patObj;
            if (editEl.TryGetCurrentPattern(ValuePattern.Pattern, out patObj))
            {
                var vp = (ValuePattern)patObj;
                if (!vp.Current.IsReadOnly)
                {
                    vp.SetValue(text);
                    Thread.Sleep(40);
                    string after = "";
                    try { after = vp.Current.Value ?? ""; } catch { }
                    if (after == text)
                    {
                        try { editEl.SetFocus(); } catch { }
                        return true;
                    }
                }
            }
        }
        catch { }

        try
        {
            var r = editEl.Current.BoundingRectangle;
            if (IsValidRect(r))
            {
                int cx = (int)(r.Left + Math.Min(30, r.Width / 2.0));
                int cy = (int)(r.Top + (r.Height / 2.0));
                ClickPoint(cx, cy);
                Thread.Sleep(50);
                try { editEl.SetFocus(); } catch { }
                SendCtrlKey(0x41); // Ctrl+A
                Thread.Sleep(40);
                if (string.IsNullOrEmpty(text))
                {
                    SendSingleKey(0x08); // Backspace
                }
                else
                {
                    Clipboard.SetText(text);
                    Thread.Sleep(40);
                    SendCtrlKey(0x56); // Ctrl+V
                }
                Thread.Sleep(60);
                return true;
            }
        }
        catch { }
        return false;
    }

    private static string GetEditValue(AutomationElement editEl)
    {
        if (editEl == null) return "";
        try
        {
            object patObj;
            if (editEl.TryGetCurrentPattern(ValuePattern.Pattern, out patObj))
            {
                return (((ValuePattern)patObj).Current.Value ?? "").Trim();
            }
        }
        catch { }
        return "";
    }

    private static string CopyGridAtPoint(int x, int y)
    {
        for (int attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                Clipboard.Clear();
                break;
            }
            catch { Thread.Sleep(15); }
        }
        ClickPoint(x, y);
        Thread.Sleep(55);
        SendCtrlKey(0x41); // Ctrl+A
        Thread.Sleep(50);
        SendCtrlKey(0x43); // Ctrl+C
        for (int i = 0; i < 14; i++)
        {
            Thread.Sleep(30);
            try
            {
                if (Clipboard.ContainsText())
                {
                    string txt = Clipboard.GetText() ?? "";
                    if (!string.IsNullOrWhiteSpace(txt))
                    {
                        return txt.Replace("\r\n", "\n").Replace("\r", "\n");
                    }
                }
            }
            catch { }
        }
        return "";
    }

    public static bool IsLikelyProductName(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return false;
        string s = text.Trim();
        string up = s.ToUpperInvariant();
        if (s.StartsWith("บริษัท") || s.StartsWith("หจก.") || s.StartsWith("ห้างหุ้นส่วน") ||
            s.StartsWith("คุณ") || s.StartsWith("นาย") || s.StartsWith("นาง"))
        {
            return false;
        }
        string[] keywords = new[] {
            "(ซีพียู)", "(เมนบอร์ด)", "(การ์ดจอ)", "(แรม)", "(เคส)", "(จอมอนิเตอร์)", "(โน้ตบุ๊ค)", "(อุปกรณ์จ่ายไฟ)", "(เอสเอสดี)", "(ซิงค์ลม)", "(ชุดน้ำ", "(เมาส์)", "(คีย์บอร์ด)",
            "CPU ", "MAINBOARD", "VGA(", "VGA ", "GEFORCE", "RADEON", "RTX ", "GTX ", "RX ", "RAM ", "DDR4", "DDR5", "M.2 ", "NVME", "SSD ", "PSU ", "CASE ", "MONITOR ", "NOTEBOOK ", "KEYBOARD ", "MOUSE ", "HEADSET ", "COOLER ", "RYZEN ", "CORE I", "INTEL 1", "80+", "GHZ", "MHZ",
            "(1Y)", "(2Y)", "(3Y)", "(5Y)", "(7Y)", "(10Y)", "(LT)"
        };
        foreach (string kw in keywords)
        {
            if (up.Contains(kw)) return true;
        }
        return false;
    }

    private static List<StockItemSummary> ParseStockItems(string rawText)
    {
        var list = new List<StockItemSummary>();
        if (string.IsNullOrWhiteSpace(rawText)) return list;
        string[] lines = rawText.Split('\n');
        int idxName = -1, idxNum = -1, idxSet = -1, idxMin = -1;

        foreach (string rawLine in lines)
        {
            string line = rawLine.Trim();
            if (string.IsNullOrEmpty(line)) continue;
            string[] cols = line.Split('\t');
            if (cols.Length < 3) continue;

            if (idxName < 0 && (line.IndexOf("Name", StringComparison.OrdinalIgnoreCase) >= 0 || line.IndexOf("Number", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                for (int i = 0; i < cols.Length; i++)
                {
                    string h = cols[i].Trim().Trim('"');
                    if (h.Equals("Name", StringComparison.OrdinalIgnoreCase) || h.Equals("Product (Name)", StringComparison.OrdinalIgnoreCase)) idxName = i;
                    else if (h.Equals("Number", StringComparison.OrdinalIgnoreCase)) idxNum = i;
                    else if (idxSet < 0 && (h.Equals("Set Price1", StringComparison.OrdinalIgnoreCase) || h.Equals("Set Price", StringComparison.OrdinalIgnoreCase) || h.StartsWith("Set Price", StringComparison.OrdinalIgnoreCase))) idxSet = i;
                    else if (idxMin < 0 && (h.Equals("Min Price1", StringComparison.OrdinalIgnoreCase) || h.Equals("Min Price", StringComparison.OrdinalIgnoreCase) || h.StartsWith("Min Price", StringComparison.OrdinalIgnoreCase))) idxMin = i;
                }
                if (idxName >= 0 || idxNum >= 0) continue;
            }

            string name = (idxName >= 0 && idxName < cols.Length) ? cols[idxName].Trim().Trim('"') : (cols.Length > 1 ? cols[1].Trim().Trim('"') : "");
            string num = (idxNum >= 0 && idxNum < cols.Length) ? cols[idxNum].Trim().Trim('"') : (cols.Length > 2 ? cols[2].Trim().Trim('"') : "");
            string setP = (idxSet >= 0 && idxSet < cols.Length) ? cols[idxSet].Trim().Trim('"') : "";
            string minP = (idxMin >= 0 && idxMin < cols.Length) ? cols[idxMin].Trim().Trim('"') : "";
            if (string.IsNullOrEmpty(name)) continue;

            list.Add(new StockItemSummary
            {
                name = name,
                number = num,
                setPrice = setP,
                minPrice = minP
            });
            if (list.Count >= 30) break;
        }
        return list;
    }

    public static StockSearchResult ExecuteStockSearch(string productName, string branchCode, bool resetCategoryZero)
    {
        var result = new StockSearchResult { ok = false, message = "", query = productName ?? "", branchName = "", items = new List<StockItemSummary>() };
        var win = FindStockWindow();
        if (win == null)
        {
            result.message = "ไม่พบหน้าต่าง iTec (เปิดหน้า \"รายงานสินค้าคงคลังตามทุนล่าสุด\" ก่อน)";
            return result;
        }

        FocusWindow(win);

        int hwnd = 0;
        try { hwnd = win.Current.NativeWindowHandle; } catch { }
        if (hwnd != cachedStockHwnd)
        {
            cachedStockHwnd = hwnd;
            cachedStockProdEdit = null;
            cachedStockBranchEdit = null;
            cachedStockBranchNameEl = null;
            cachedStockCatEdit = null;
            cachedStockSearchBtn = null;
        }

        string prevClip = null;
        try { if (Clipboard.ContainsText()) prevClip = Clipboard.GetText(); } catch { }

        try
        {
            if (!IsElementAlive(cachedStockBranchEdit)) cachedStockBranchEdit = FindEditRightOfLabel(win, "Branch", 120);
            if (!string.IsNullOrWhiteSpace(branchCode) && cachedStockBranchEdit != null)
            {
                SetEditValue(cachedStockBranchEdit, branchCode.Trim());
                SendKeys.SendWait("{TAB}");
                Thread.Sleep(35);
            }

            if (resetCategoryZero)
            {
                if (!IsElementAlive(cachedStockCatEdit)) cachedStockCatEdit = FindEditRightOfLabel(win, "Category", 120);
                if (cachedStockCatEdit != null && GetEditValue(cachedStockCatEdit) != "0")
                {
                    SetEditValue(cachedStockCatEdit, "0");
                    SendKeys.SendWait("{TAB}");
                    Thread.Sleep(35);
                }
            }

            if (!IsElementAlive(cachedStockProdEdit)) cachedStockProdEdit = FindEditRightOfLabel(win, "Product Name", 180);
            if (cachedStockProdEdit == null)
            {
                result.message = "ไม่พบช่อง Product Name ในหน้าต่าง iTec";
                return result;
            }
            if (!SetEditValue(cachedStockProdEdit, productName))
            {
                result.message = "ไม่สามารถวางข้อความลงช่อง Product Name ได้";
                return result;
            }
            Thread.Sleep(25);

            if (!IsElementAlive(cachedStockSearchBtn)) cachedStockSearchBtn = FindSearchButton(win);
            InvokeSearch(win, cachedStockSearchBtn);
            Thread.Sleep(360);

            // อ่านชื่อสาขาจากช่อง Branch + ช่องชื่อสาขาข้างๆ (ใช้แคชเพื่อลดการสแกน UIA ซ้ำ)
            string brCodeVal = GetEditValue(cachedStockBranchEdit);
            result.branchName = string.IsNullOrEmpty(brCodeVal) ? "" : ("สาขา " + brCodeVal);
            if (cachedStockBranchEdit != null)
            {
                try
                {
                    if (!IsElementAlive(cachedStockBranchNameEl))
                    {
                        var brRect = cachedStockBranchEdit.Current.BoundingRectangle;
                        double brMidY = brRect.Top + brRect.Height / 2.0;
                        var edits = win.FindAll(TreeScope.Descendants, new OrCondition(
                            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ComboBox),
                            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit)
                        ));
                        foreach (AutomationElement ed in edits)
                        {
                            System.Windows.Rect er;
                            try { er = ed.Current.BoundingRectangle; } catch { continue; }
                            if (!IsValidRect(er)) continue;
                            if (Math.Abs((er.Top + er.Height / 2.0) - brMidY) > 16) continue;
                            if (er.Left >= brRect.Right - 4 && er.Left < brRect.Right + 50 && er.Width > 150)
                            {
                                string v = GetEditValue(ed);
                                if (string.IsNullOrWhiteSpace(v)) { try { v = (ed.Current.Name ?? "").Trim(); } catch { } }
                                if (!string.IsNullOrWhiteSpace(v) && !v.Equals("Serial", StringComparison.OrdinalIgnoreCase) && v.Length >= 8)
                                {
                                    cachedStockBranchNameEl = ed;
                                    break;
                                }
                            }
                        }
                    }
                    if (IsElementAlive(cachedStockBranchNameEl))
                    {
                        string v = GetEditValue(cachedStockBranchNameEl);
                        if (string.IsNullOrWhiteSpace(v)) { try { v = (cachedStockBranchNameEl.Current.Name ?? "").Trim(); } catch { } }
                        if (!string.IsNullOrWhiteSpace(v) && !v.Equals("Serial", StringComparison.OrdinalIgnoreCase) && v.Length >= 8)
                        {
                            result.branchName = v;
                        }
                    }
                }
                catch { }
            }

            // คัดลอกตารางผลลัพธ์สต็อก (Name, Number, Set Price1, Min Price1)
            var wr = win.Current.BoundingRectangle;
            if (IsValidRect(wr))
            {
                int gx = (int)(wr.Left + wr.Width * 0.25);
                int gy = (int)(wr.Top + wr.Height * 0.42);
                string stockRaw = CopyGridAtPoint(gx, gy);
                result.items = ParseStockItems(stockRaw);
            }

            result.ok = true;
            result.message = "ค้นหาแล้ว";
            return result;
        }
        finally
        {
            if (prevClip != null)
            {
                try { Clipboard.SetText(prevClip); } catch { }
            }
        }
    }

    private static List<SellBillSummary> ParseBillSummaries(string billsText)
    {
        var list = new List<SellBillSummary>();
        if (string.IsNullOrWhiteSpace(billsText)) return list;
        string[] lines = billsText.Split('\n');
        int idxDocNo = -1, idxDocDate = -1, idxTotal = -1, idxBranch = -1, idxCusCode = -1, idxCusName = -1;
        int dataIndex = 0;

        foreach (string rawLine in lines)
        {
            string line = rawLine.Trim();
            if (string.IsNullOrEmpty(line)) continue;
            string[] cols = line.Split('\t');
            if (cols.Length < 4) continue;

            if (idxDocNo < 0 && line.IndexOf("DocNo", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                for (int i = 0; i < cols.Length; i++)
                {
                    string h = cols[i].Trim().Trim('"');
                    if (h.Equals("DocNo", StringComparison.OrdinalIgnoreCase)) idxDocNo = i;
                    else if (h.Equals("DocDate", StringComparison.OrdinalIgnoreCase)) idxDocDate = i;
                    else if (h.Equals("Total Price", StringComparison.OrdinalIgnoreCase)) idxTotal = i;
                    else if (h.Equals("Branch (Name)", StringComparison.OrdinalIgnoreCase)) idxBranch = i;
                    else if (h.Equals("Customer (Code)", StringComparison.OrdinalIgnoreCase) || h.Equals("Customer Code", StringComparison.OrdinalIgnoreCase)) idxCusCode = i;
                    else if (h.Equals("Customer (Name)", StringComparison.OrdinalIgnoreCase) || h.Equals("Customer Name", StringComparison.OrdinalIgnoreCase)) idxCusName = i;
                }
                continue;
            }

            string docNo = (idxDocNo >= 0 && idxDocNo < cols.Length) ? cols[idxDocNo].Trim().Trim('"') : (cols.Length > 3 ? cols[3].Trim().Trim('"') : "");
            string docDate = (idxDocDate >= 0 && idxDocDate < cols.Length) ? cols[idxDocDate].Trim().Trim('"') : (cols.Length > 5 ? cols[5].Trim().Trim('"') : "");
            string totalPrice = (idxTotal >= 0 && idxTotal < cols.Length) ? cols[idxTotal].Trim().Trim('"') : "";
            string branch = (idxBranch >= 0 && idxBranch < cols.Length) ? cols[idxBranch].Trim().Trim('"') : "";
            string cusCode = (idxCusCode >= 0 && idxCusCode < cols.Length) ? cols[idxCusCode].Trim().Trim('"') : "";
            string cusName = (idxCusName >= 0 && idxCusName < cols.Length) ? cols[idxCusName].Trim().Trim('"') : "";
            if (string.IsNullOrEmpty(docNo) && string.IsNullOrEmpty(docDate)) continue;

            list.Add(new SellBillSummary
            {
                index = dataIndex++,
                docNo = docNo,
                docDate = docDate,
                totalPrice = totalPrice,
                branch = branch,
                customerCode = cusCode,
                customerName = cusName
            });
        }
        return list;
    }

    public static SellBillResult FetchSellBill(string query, int billIndex = 0, bool skipSearch = false, string branchCode = "")
    {
        var res = new SellBillResult
        {
            ok = false,
            error = "",
            query = query ?? "",
            customerLabel = "",
            productsText = "",
            paymentText = "",
            selectedBillIndex = Math.Max(0, billIndex),
            bills = new List<SellBillSummary>()
        };
        var win = FindSellBillWindow();
        if (win == null)
        {
            res.error = "ไม่พบหน้าต่าง iTec \"แสดงรายการขายสินค้าแบบบิล (Sell Bill View)\" กรุณาเปิดหน้านี้ใน iTec ก่อนครับ";
            return res;
        }

        FocusWindow(win);

        int hwnd = 0;
        try { hwnd = win.Current.NativeWindowHandle; } catch { }
        if (hwnd != cachedBillHwnd)
        {
            cachedBillHwnd = hwnd;
            cachedBillCusEdit = null;
            cachedBillBranchEdit = null;
            cachedBillSearchBtn = null;
            cachedBillPayLbl = null;
        }

        string prevClip = null;
        try { if (Clipboard.ContainsText()) prevClip = Clipboard.GetText(); } catch { }

        try
        {
            if (!skipSearch && !string.IsNullOrWhiteSpace(branchCode))
            {
                if (!IsElementAlive(cachedBillBranchEdit)) cachedBillBranchEdit = FindEditRightOfLabel(win, "Branch", 120);
                if (cachedBillBranchEdit != null && GetEditValue(cachedBillBranchEdit) != branchCode.Trim())
                {
                    SetEditValue(cachedBillBranchEdit, branchCode.Trim());
                    SendKeys.SendWait("{TAB}");
                    Thread.Sleep(40);
                }
            }

            if (!IsElementAlive(cachedBillCusEdit)) cachedBillCusEdit = FindEditRightOfLabel(win, "Customer Code", 180);
            var cusEdit = cachedBillCusEdit;
            if (!skipSearch)
            {
                if (cusEdit == null)
                {
                    res.error = "ไม่พบช่อง Customer Code ในหน้า Sell Bill View";
                    return res;
                }

                // 1) พิมพ์ชื่อลูกค้า / เบอร์โทร / เลขคำสั่งซื้อ ลงช่อง Customer Code แล้วกด Enter
                var cr = cusEdit.Current.BoundingRectangle;
                if (!SetEditValue(cusEdit, query.Trim()))
                {
                    res.error = "ไม่สามารถกรอกช่อง Customer Code ได้ (หยุดค้นหาเพื่อกัน iTec ค้าง)";
                    return res;
                }
                string typedCode = GetEditValue(cusEdit);
                if (string.IsNullOrWhiteSpace(typedCode))
                {
                    res.error = "ช่อง Customer Code ยังว่างหลังวางข้อความ (หยุดค้นหาเพื่อกัน iTec ค้าง)";
                    return res;
                }
                if (IsValidRect(cr))
                {
                    ClickPoint((int)(cr.Left + Math.Min(30, cr.Width / 2.0)), (int)(cr.Top + cr.Height / 2.0));
                    Thread.Sleep(20);
                }
                SendSingleKey(VK_RETURN);
                Thread.Sleep(240);

                // Safety Guard เด็ดขาด: ห้ามกด Search เด็ดขาดถ้าช่อง Customer Code ว่าง (ป้องกัน iTec ค้นหาบิลทั้งหมด 4 แสนรายการจนค้าง)
                string afterCode = GetEditValue(cusEdit);
                if (string.IsNullOrWhiteSpace(afterCode) || afterCode.Length < 3)
                {
                    res.error = "ไม่พบ \"" + query.Trim() + "\" ในช่อง Customer Code ของ iTec (หยุดค้นหาอัตโนมัติเพื่อไม่ให้ iTec ค้าง)";
                    return res;
                }

                // 2) กดปุ่ม Search (ใช้แคชปุ่ม Search ไม่ต้องสแกนทั้งหน้าต่างซ้ำ)
                if (!IsElementAlive(cachedBillSearchBtn)) cachedBillSearchBtn = FindSearchButton(win);
                InvokeSearch(win, cachedBillSearchBtn);
                Thread.Sleep(420);
            }

            // 3) หาตำแหน่งตาราง 3 ส่วน (กลาง = บิล, ล่างซ้าย = สินค้า, ล่างขวา = การชำระเงิน)
            var wr = win.Current.BoundingRectangle;
            if (!IsValidRect(wr))
            {
                res.error = "ไม่สามารถอ่านขนาดหน้าต่าง Sell Bill View ได้";
                return res;
            }

            int billClickX = (int)(wr.Left + wr.Width * 0.25);
            int billClickY = (int)(wr.Top + wr.Height * 0.35);

            int prodClickX = (int)(wr.Left + wr.Width * 0.22);
            int prodClickY = (int)(wr.Top + wr.Height * 0.78);

            int payClickX = (int)(wr.Left + wr.Width * 0.68);
            int payClickY = (int)(wr.Top + wr.Height * 0.78);

            // ปรับพิกัดจากแคชป้าย "รายละเอียดการชำระเงิน"
            if (!IsElementAlive(cachedBillPayLbl)) cachedBillPayLbl = FindLabelElement(win, "รายละเอียดการชำระเงิน");
            if (cachedBillPayLbl != null)
            {
                var pr = cachedBillPayLbl.Current.BoundingRectangle;
                if (IsValidRect(pr))
                {
                    payClickX = (int)(pr.Left + Math.Min(120, Math.Max(40, pr.Width * 0.35)));
                    payClickY = (int)(pr.Bottom + 72);
                    prodClickY = payClickY;
                    prodClickX = (int)(wr.Left + Math.Max(80, (pr.Left - wr.Left) * 0.35));
                }
            }

            // ดึงรายชื่อบิลทั้งหมดในตารางกลาง (สำหรับให้เลือกบิลเมื่อมีหลายบิล)
            string billsRaw = CopyGridAtPoint(billClickX, billClickY);
            res.bills = ParseBillSummaries(billsRaw);

            // เลือกแถวบิลที่ต้องการ (ค่าเริ่มต้น = แถวแรก index 0)
            int targetIdx = 0;
            if (res.bills.Count > 1)
            {
                ClickPoint(billClickX, billClickY);
                Thread.Sleep(70);
                SendCtrlKey(VK_HOME);
                Thread.Sleep(40);
                targetIdx = Math.Max(0, Math.Min(billIndex, res.bills.Count - 1));
                res.selectedBillIndex = targetIdx;
                for (int k = 0; k < targetIdx; k++)
                {
                    SendSingleKey(VK_DOWN);
                    Thread.Sleep(35);
                }
                Thread.Sleep(140);
            }

            // 4) คัดลอกตารางสินค้าด้านล่างซ้าย (Ctrl+A -> Ctrl+C)
            string prodText = CopyGridAtPoint(prodClickX, prodClickY);
            if (string.IsNullOrWhiteSpace(prodText) || prodText.IndexOf('\t') < 0)
            {
                Thread.Sleep(280);
                ClickPoint(billClickX, billClickY);
                if (res.bills.Count > 1)
                {
                    Thread.Sleep(50);
                    SendCtrlKey(VK_HOME);
                    Thread.Sleep(35);
                    for (int k = 0; k < targetIdx; k++)
                    {
                        SendSingleKey(VK_DOWN);
                        Thread.Sleep(30);
                    }
                }
                Thread.Sleep(150);
                prodText = CopyGridAtPoint(prodClickX, prodClickY);
            }

            // 5) คัดลอกตารางรายละเอียดการชำระเงินด้านล่างขวา (Create Time)
            string payText = CopyGridAtPoint(payClickX, payClickY);

            if (string.IsNullOrWhiteSpace(prodText))
            {
                res.error = "ไม่พบรายการสินค้าในบิล (ลองเช็กว่าหน้า Sell Bill View เจอบิลของลูกค้าคนนี้หรือไม่)";
                return res;
            }

            res.ok = true;
            res.productsText = prodText;
            res.paymentText = payText;
            return res;
        }
        finally
        {
            if (prevClip != null)
            {
                try { Clipboard.SetText(prevClip); } catch { }
            }
        }
    }

    public static WindowStatusSummary GetWindowStatus()
    {
        bool hasStock = false;
        bool hasBill = false;
        var root = AutomationElement.RootElement;
        if (root != null)
        {
            var windows = root.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window));
            foreach (AutomationElement win in windows)
            {
                string name = "";
                try { name = win.Current.Name ?? ""; } catch { continue; }
                if (!hasStock && (name.IndexOf("View Stock by Last Cost", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    name.IndexOf("รายงานสินค้าคงคลัง", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    hasStock = true;
                }
                if (!hasBill && (name.IndexOf("Sell Bill View", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    name.IndexOf("แสดงรายการขายสินค้าแบบบิล", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    hasBill = true;
                }
                if (hasStock && hasBill) break;
            }
        }
        string s1 = hasStock ? "✓ สต็อก" : "✗ สต็อก";
        string s2 = hasBill ? "✓ บิลขาย" : "✗ บิลขาย";
        return new WindowStatusSummary
        {
            hasStockWindow = hasStock,
            hasSellBillWindow = hasBill,
            summary = string.Format("iTec: {0} | {1}", s1, s2)
        };
    }

    public static string InspectWindows()
    {
        return GetWindowStatus().summary;
    }
}

public class HotkeyForm : Form
{
    public event Action<int> HotkeyTriggered;

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == ITecNative.WM_HOTKEY)
        {
            var handler = HotkeyTriggered;
            if (handler != null) handler(m.WParam.ToInt32());
        }
        base.WndProc(ref m);
    }
}
"@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @(
    'System.Windows.Forms',
    'System.Drawing',
    'UIAutomationClient',
    'UIAutomationTypes',
    'WindowsBase'
)

# Prevent duplicate instances (per-user session)
$mutexCreated = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\OneClickITecHelperMutex', [ref]$mutexCreated)
if (-not $mutexCreated) {
    Start-Process $bridgeUrl
    exit 0
}

[System.Windows.Forms.Application]::EnableVisualStyles()

# Hidden message-only host form for Global Hotkeys + STA HTTP Bridge (no floating window!)
$form = New-Object HotkeyForm
$form.Text = 'One Click iTec + iCheck'
$form.Size = New-Object System.Drawing.Size(1, 1)
$form.ShowInTaskbar = $false
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized
$form.Opacity = 0

$script:startupLnkPath = Join-Path ([Environment]::GetFolderPath('Startup')) 'One Click iTec.lnk'
$script:ps1FilePath = $MyInvocation.MyCommand.Path
$script:workDir = $scriptDir

function Test-AutoStartEnabled {
    return (Test-Path $script:startupLnkPath)
}

function Set-AutoStartEnabled {
    param([bool]$enable)
    if ($enable) {
        $ws = New-Object -ComObject WScript.Shell
        $sc = $ws.CreateShortcut($script:startupLnkPath)
        $sc.TargetPath = 'powershell.exe'
        $sc.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$($script:ps1FilePath)`" -Silent"
        $sc.WorkingDirectory = $script:workDir
        $sc.WindowStyle = 7
        $sc.Description = 'One Click iTec + iCheck Auto-Start'
        $sc.Save()
        return $true
    } else {
        if (Test-Path $script:startupLnkPath) {
            Remove-Item -Path $script:startupLnkPath -Force -ErrorAction SilentlyContinue
        }
        return $false
    }
}

# System Tray Icon (คลิกซ้าย = เปิด iCheck, คลิกขวา = เมนูเปิด iCheck / Auto-Start / ปิดโปรแกรม)
$trayMenu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $trayMenu.Items.Add('เปิดหน้าเว็บ iCheck')
$miOpen.Add_Click({ Start-Process $bridgeUrl })
$miAutoStart = New-Object System.Windows.Forms.ToolStripMenuItem('เปิดอัตโนมัติพร้อม Windows')
$miAutoStart.CheckOnClick = $true
$miAutoStart.Checked = (Test-AutoStartEnabled)
$miAutoStart.Add_Click({
    Set-AutoStartEnabled $miAutoStart.Checked | Out-Null
})
$trayMenu.Items.Add($miAutoStart) | Out-Null
$trayMenu.Items.Add('-') | Out-Null
$miExit = $trayMenu.Items.Add('ปิด One Click iTec')
$miExit.Add_Click({ $form.Close() })

$trayIcon = New-Object System.Windows.Forms.NotifyIcon
$trayIcon.Icon = [System.Drawing.SystemIcons]::Application
$trayIcon.Text = 'One Click iTec + iCheck (F8 ดึงบิล | F9 เช็กสต็อก)'
$trayIcon.ContextMenuStrip = $trayMenu
$trayIcon.Visible = $true
$trayIcon.Add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Start-Process $bridgeUrl
    }
})

$script:isBusy = $false
$script:autoStockSeq = 0
$script:latestAutoStock = $null
$script:hkStatus = @{ f8 = $false; f9 = $false; ctrlShiftF = $false }

$runSearch = {
    param([string]$queryText, [string]$branchOverride = '', $resetCatOverride = $true)
    $clean = [string]$queryText
    if ($null -eq $clean) { $clean = '' }
    $clean = ($clean -replace "[\r\n]+", ' ').Trim()
    if (-not $clean) {
        return @{ ok = $false; message = 'ยังไม่มีข้อความสำหรับค้นหา'; query = ''; branchName = ''; items = @() }
    }
    $useBranch = if ($null -ne $branchOverride) { [string]$branchOverride } else { '' }
    $useReset = if ($null -ne $resetCatOverride) { [bool]$resetCatOverride } else { $true }
    $sr = [ITecNative]::ExecuteStockSearch($clean, $useBranch, $useReset)
    return @{
        ok = $sr.ok
        message = $sr.message
        query = $sr.query
        branchName = $sr.branchName
        items = $sr.items
    }
}

$runClipboardSearch = {
    if ($script:isBusy) { return }
    $script:isBusy = $true
    try {
        [ITecNative]::WaitForModifiersReleased(450)
        $clip = ''
        try {
            if ([System.Windows.Forms.Clipboard]::ContainsText()) {
                $clip = [System.Windows.Forms.Clipboard]::GetText()
            }
        } catch {}
        $r = & $runSearch $clip '' $true
        $script:autoStockSeq++
        $script:latestAutoStock = @{
            seq = $script:autoStockSeq
            ok = $r.ok
            message = $r.message
            query = $r.query
            branchName = $r.branchName
            items = $r.items
        }
        if (-not $r.ok -and $r.message) {
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F9)', $r.message, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
        }
    } finally {
        $script:isBusy = $false
    }
}

$script:autoBillSeq = 0
$script:latestAutoBill = $null

$runClipboardBill = {
    if ($script:isBusy) { return }
    $script:isBusy = $true
    try {
        [ITecNative]::WaitForModifiersReleased(450)
        $clip = ''
        try {
            if ([System.Windows.Forms.Clipboard]::ContainsText()) {
                $clip = [System.Windows.Forms.Clipboard]::GetText()
            }
        } catch {}
        $clean = ($clip -replace "[\r\n]+", ' ').Trim()
        if (-not $clean) {
            $script:autoBillSeq++
            $script:latestAutoBill = @{
                seq = $script:autoBillSeq
                ok = $false
                error = 'ไม่พบข้อความในคลิปบอร์ดสำหรับดึงบิล (คัดลอกชื่อ/เบอร์/เลขคำสั่งซื้อก่อนกด F8)'
                query = ''
                productsText = ''
                paymentText = ''
                selectedBillIndex = 0
                bills = @()
            }
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F8)', $script:latestAutoBill.error, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
            return
        }
        # ป้องกันกด F8 ผิดตอนคัดลอกชื่อสินค้ามาเช็กสต็อก -> แจ้งเตือนแทนการเงียบ
        if ([ITecNative]::IsLikelyProductName($clean)) {
            $script:autoBillSeq++
            $script:latestAutoBill = @{
                seq = $script:autoBillSeq
                ok = $false
                error = 'ข้อความในคลิปบอร์ดดูเหมือนชื่อสินค้า (กด F9 เพื่อเช็กสต็อกแทน)'
                query = $clean
                productsText = ''
                paymentText = ''
                selectedBillIndex = 0
                bills = @()
            }
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F8)', $script:latestAutoBill.error, [System.Windows.Forms.ToolTipIcon]::Info) } catch {}
            return
        }
        $billRes = [ITecNative]::FetchSellBill($clean, 0, $false)
        $script:autoBillSeq++
        $script:latestAutoBill = @{
            seq = $script:autoBillSeq
            ok = $billRes.ok
            error = $billRes.error
            query = $clean
            customerLabel = $billRes.customerLabel
            productsText = $billRes.productsText
            paymentText = $billRes.paymentText
            selectedBillIndex = $billRes.selectedBillIndex
            bills = $billRes.bills
        }
        if (-not $billRes.ok -and $billRes.error) {
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F8)', $billRes.error, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
        }
    } finally {
        $script:isBusy = $false
    }
}

$HOTKEY_F8 = 100
$HOTKEY_F9 = 101
$HOTKEY_CTRL_SHIFT_F = 102

$form.Add_HotkeyTriggered({
    param($hkId)
    if ($hkId -eq $HOTKEY_F8) {
        & $runClipboardBill
    } else {
        & $runClipboardSearch
    }
})

# ==================== Local HTTP Bridge (iCheck V3 <-> iTec) ====================
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($bridgeUrl)
$httpStarted = $false
$httpError = ''
try {
    $listener.Start()
    $httpStarted = $true
} catch {
    $httpStarted = $false
    $httpError = $_.Exception.Message
}

if (-not $httpStarted) {
    $errMsg = "ไม่สามารถเปิด Local Bridge ที่ $bridgeUrl ได้ (พอร์ตอาจถูกใช้งานอยู่)`nรายละเอียด: $httpError"
    try { $trayIcon.Visible = $false; $trayIcon.Dispose() } catch {}
    try { $listener.Close() } catch {}
    try { $mutex.ReleaseMutex() } catch {}
    try { $mutex.Dispose() } catch {}
    if (-not $Silent) {
        [System.Windows.Forms.MessageBox]::Show($errMsg, 'One Click iTec', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
    }
    exit 1
}

$serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$serializer.MaxJsonLength = 10485760

$readRequestBody = {
    param($req)
    $reader = $null
    try {
        $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
        return $reader.ReadToEnd()
    } finally {
        if ($null -ne $reader) {
            try { $reader.Dispose() } catch {}
        }
    }
}

$sendJson = {
    param($resp, $obj, [int]$statusCode = 200)
    $json = $obj | ConvertTo-Json -Depth 6 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $resp.StatusCode = $statusCode
    $resp.ContentType = 'application/json; charset=utf-8'
    $resp.Headers.Add('Access-Control-Allow-Origin', '*')
    $resp.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
    $resp.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $resp.ContentLength64 = $bytes.Length
    $resp.OutputStream.Write($bytes, 0, $bytes.Length)
    $resp.OutputStream.Close()
}

$httpTimer = New-Object System.Windows.Forms.Timer
$httpTimer.Interval = 20
$pendingContext = $null

$httpTimer.Add_Tick({
    if (-not $httpStarted -or -not $listener.IsListening) { return }
    if ($null -eq $script:pendingContext) {
        try {
            $script:pendingContext = $listener.BeginGetContext($null, $null)
        } catch { return }
    }
    if ($null -ne $script:pendingContext -and $script:pendingContext.IsCompleted) {
        $ctx = $null
        try {
            $ctx = $listener.EndGetContext($script:pendingContext)
        } catch {
            $script:pendingContext = $null
            return
        }
        $script:pendingContext = $null

        $req = $ctx.Request
        $resp = $ctx.Response
        try {
            if ($req.HttpMethod -eq 'OPTIONS') {
                & $sendJson $resp @{ ok = $true } 200
                return
            }

            $path = $req.Url.AbsolutePath.ToLowerInvariant()
            if ($req.HttpMethod -eq 'GET' -and ($path -eq '/' -or $path -eq '/icheck.html')) {
                if (Test-Path $icheckHtmlPath) {
                    $htmlBytes = [System.IO.File]::ReadAllBytes($icheckHtmlPath)
                    $resp.StatusCode = 200
                    $resp.ContentType = 'text/html; charset=utf-8'
                    $resp.ContentLength64 = $htmlBytes.Length
                    $resp.OutputStream.Write($htmlBytes, 0, $htmlBytes.Length)
                    $resp.OutputStream.Close()
                } else {
                    & $sendJson $resp @{ ok = $false; error = 'ไม่พบไฟล์ iCheck.html' } 404
                }
                return
            }

            if ($req.HttpMethod -eq 'GET' -and $path -eq '/api/status') {
                $ws = [ITecNative]::GetWindowStatus()
                & $sendJson $resp @{
                    ok = $true
                    hasStockWindow = $ws.hasStockWindow
                    hasSellBillWindow = $ws.hasSellBillWindow
                    autoStart = (Test-AutoStartEnabled)
                    busy = $script:isBusy
                    hotkeys = $script:hkStatus
                    summary = $ws.summary
                } 200
                return
            }

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/autostart') {
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $en = if ($payload -and $payload.ContainsKey('enabled')) { [bool]$payload['enabled'] } else { $false }
                $cur = Set-AutoStartEnabled $en
                $miAutoStart.Checked = $cur
                & $sendJson $resp @{ ok = $true; enabled = $cur } 200
                return
            }

            if ($req.HttpMethod -eq 'GET' -and $path -eq '/api/latest-bill') {
                if ($null -ne $script:latestAutoBill) {
                    & $sendJson $resp $script:latestAutoBill 200
                } else {
                    & $sendJson $resp @{ seq = 0 } 200
                }
                return
            }

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/search-bill') {
                if ($script:isBusy) {
                    & $sendJson $resp @{ ok = $false; busy = $true; error = 'ระบบกำลังทำงานกับ iTec อยู่ กรุณารอสักครู่แล้วลองใหม่' } 409
                    return
                }
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $q = if ($payload -and $payload.ContainsKey('query')) { [string]$payload['query'] } else { '' }
                $billIdx = if ($payload -and $payload.ContainsKey('billIndex')) { [int]$payload['billIndex'] } else { 0 }
                $skipSearch = if ($payload -and $payload.ContainsKey('skipSearch')) { [bool]$payload['skipSearch'] } else { $false }
                $billBranch = if ($payload -and $payload.ContainsKey('branch')) { [string]$payload['branch'] } else { '' }
                if (-not $skipSearch -and -not $q.Trim()) {
                    & $sendJson $resp @{ ok = $false; error = 'กรุณาระบุชื่อลูกค้า เบอร์มือถือ หรือเลขคำสั่งซื้อ' } 400
                    return
                }
                $script:isBusy = $true
                try {
                    $billRes = [ITecNative]::FetchSellBill($q.Trim(), $billIdx, $skipSearch, $billBranch)
                } finally {
                    $script:isBusy = $false
                }
                & $sendJson $resp @{
                    ok = $billRes.ok
                    error = $billRes.error
                    query = $q.Trim()
                    customerLabel = $billRes.customerLabel
                    productsText = $billRes.productsText
                    paymentText = $billRes.paymentText
                    selectedBillIndex = $billRes.selectedBillIndex
                    bills = $billRes.bills
                } 200
                return
            }

            if ($req.HttpMethod -eq 'GET' -and $path -eq '/api/latest-stock') {
                if ($null -ne $script:latestAutoStock) {
                    & $sendJson $resp $script:latestAutoStock 200
                } else {
                    & $sendJson $resp @{ seq = 0 } 200
                }
                return
            }

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/search-stock') {
                if ($script:isBusy) {
                    & $sendJson $resp @{ ok = $false; busy = $true; message = 'ระบบกำลังทำงานกับ iTec อยู่ กรุณารอสักครู่แล้วลองใหม่' } 409
                    return
                }
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $q = if ($payload -and $payload.ContainsKey('query')) { [string]$payload['query'] } else { '' }
                $br = if ($payload -and $payload.ContainsKey('branch')) { [string]$payload['branch'] } else { $null }
                $rc = if ($payload -and $payload.ContainsKey('resetCategory')) { [bool]$payload['resetCategory'] } else { $null }
                $script:isBusy = $true
                try {
                    $r = & $runSearch $q $br $rc
                } finally {
                    $script:isBusy = $false
                }
                & $sendJson $resp $r 200
                return
            }

            & $sendJson $resp @{ ok = $false; error = 'Not Found' } 404
        } catch {
            try { & $sendJson $resp @{ ok = $false; error = $_.Exception.Message } 500 } catch { try { $resp.Abort() } catch {} }
        }
    }
})

$form.Add_Shown({
    $form.Hide()
    $script:hkStatus.f8 = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_F8, [ITecNative]::MOD_NOREPEAT, [uint32][System.Windows.Forms.Keys]::F8)
    $script:hkStatus.f9 = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_F9, [ITecNative]::MOD_NOREPEAT, [uint32][System.Windows.Forms.Keys]::F9)
    $script:hkStatus.ctrlShiftF = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F, ([ITecNative]::MOD_CONTROL -bor [ITecNative]::MOD_SHIFT -bor [ITecNative]::MOD_NOREPEAT), [uint32][System.Windows.Forms.Keys]::F)
    if ($httpStarted) {
        $httpTimer.Start()
        if (-not $Silent) {
            Start-Process $bridgeUrl
        }
    }
})

$form.Add_FormClosing({
    try { $httpTimer.Stop() } catch {}
    try { if ($listener.IsListening) { $listener.Stop() }; $listener.Close() } catch {}
    try { $trayIcon.Visible = $false; $trayIcon.Dispose() } catch {}
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_F8) | Out-Null
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_F9) | Out-Null
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F) | Out-Null
    try { $mutex.ReleaseMutex() } catch {}
    try { $mutex.Dispose() } catch {}
})

[System.Windows.Forms.Application]::Run($form)
