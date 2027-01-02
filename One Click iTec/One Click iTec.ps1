# One Click iTec + iCheck Bridge (Windows)
# Zero-install: Windows PowerShell 5.1 + .NET WinForms + UIAutomation + Local HTTP Server
# - Global Hotkeys: F9 (Fetch bill in "Sell Bill View"), F10 or Ctrl+Shift+F (Stock search in "View Stock by Last Cost")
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
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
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
    public string lastCostBeforeVat { get; set; }
    public string lastCostAfterVat { get; set; }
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

public class ClaimBillEntry
{
    public int index { get; set; }
    public string productsText { get; set; }
}

public class ClaimBillsResult
{
    public bool ok { get; set; }
    public string error { get; set; }
    public List<ClaimBillEntry> claims { get; set; }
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
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern IntPtr WindowFromPoint(POINT pt);

    [DllImport("user32.dll")]
    public static extern bool ScreenToClient(IntPtr hWnd, ref POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, string lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, StringBuilder lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    private static extern IntPtr SetFocus(IntPtr hWnd);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
        public int Width { get { return Right - Left; } }
        public int Height { get { return Bottom - Top; } }
    }

    private class ChildWinInfo
    {
        public IntPtr Hwnd;
        public IntPtr Parent;
        public string ClassName;
        public string Text;
        public RECT Rect;
        public bool Visible;
    }

    private const uint WM_SETTEXT = 0x000C;
    private const uint WM_GETTEXT = 0x000D;
    private const uint WM_GETTEXTLENGTH = 0x000E;
    private const uint WM_KEYDOWN = 0x0100;
    private const uint WM_KEYUP = 0x0101;
    private const uint WM_LBUTTONDOWN = 0x0201;
    private const uint WM_LBUTTONUP = 0x0202;

    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const byte VK_TAB = 0x09;
    private const byte VK_SHIFT = 0x10;
    private const byte VK_CONTROL = 0x11;
    private const byte VK_MENU = 0x12;
    private const byte VK_RETURN = 0x0D;
    private const byte VK_DOWN = 0x28;
    private const byte VK_HOME = 0x24;
    private const byte VK_F12 = 0x7B;
    private const int SW_MINIMIZE = 6;
    private const int SW_RESTORE = 9;

    private static IntPtr MakeLParam(int loWord, int hiWord)
    {
        return (IntPtr)(((hiWord & 0xFFFF) << 16) | (loWord & 0xFFFF));
    }

    private static string GetWinText(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return "";
        int len = GetWindowTextLength(hWnd);
        if (len <= 0) return "";
        var sb = new StringBuilder(len + 2);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static string GetEditTextWin32(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return "";
        int len = (int)SendMessage(hWnd, WM_GETTEXTLENGTH, IntPtr.Zero, IntPtr.Zero);
        if (len <= 0) return "";
        var sb = new StringBuilder(len + 2);
        SendMessage(hWnd, WM_GETTEXT, (IntPtr)sb.Capacity, sb);
        return sb.ToString();
    }

    private static string GetWinClass(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return "";
        var sb = new StringBuilder(256);
        int n = GetClassName(hWnd, sb, sb.Capacity);
        return n > 0 ? sb.ToString() : "";
    }

    private static void FocusControlWin32(IntPtr topHwnd, IntPtr childHwnd)
    {
        if (childHwnd == IntPtr.Zero || !IsWindow(childHwnd)) return;
        uint pid;
        uint targetTid = GetWindowThreadProcessId(topHwnd != IntPtr.Zero ? topHwnd : childHwnd, out pid);
        uint curTid = GetCurrentThreadId();
        bool attached = false;
        try
        {
            if (targetTid != 0 && targetTid != curTid)
            {
                attached = AttachThreadInput(curTid, targetTid, true);
            }
            SetFocus(childHwnd);
        }
        finally
        {
            if (attached)
            {
                AttachThreadInput(curTid, targetTid, false);
            }
        }
    }

    private static bool ForceForegroundWindow(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
        if (IsIconic(hwnd))
        {
            ShowWindow(hwnd, SW_RESTORE);
        }
        IntPtr fg = GetForegroundWindow();
        if (fg == hwnd) return true;
        uint pid1, pid2;
        uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid1) : 0;
        uint targetTid = GetWindowThreadProcessId(hwnd, out pid2);
        uint curTid = GetCurrentThreadId();
        bool attFg = false, attTarget = false;
        try
        {
            if (fgTid != 0 && fgTid != curTid) attFg = AttachThreadInput(curTid, fgTid, true);
            if (targetTid != 0 && targetTid != curTid && targetTid != fgTid) attTarget = AttachThreadInput(curTid, targetTid, true);
            return SetForegroundWindow(hwnd);
        }
        finally
        {
            if (attTarget) AttachThreadInput(curTid, targetTid, false);
            if (attFg) AttachThreadInput(curTid, fgTid, false);
        }
    }

    public static bool FocusICheckWindow()
    {
        IntPtr found = IntPtr.Zero;
        var browserHwnds = new List<IntPtr>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            string title = GetWinText(hWnd);
            if (string.IsNullOrEmpty(title)) return true;
            string cls = GetWinClass(hWnd);
            bool isBrowser = cls.Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase) ||
                             cls.IndexOf("MozillaWindowClass", StringComparison.OrdinalIgnoreCase) >= 0 ||
                             cls.Equals("ApplicationFrameWindow", StringComparison.OrdinalIgnoreCase);
            if (!isBrowser) return true;
            if (title.IndexOf("iCheck", StringComparison.OrdinalIgnoreCase) >= 0 &&
                title.IndexOf("One Click iTec", StringComparison.OrdinalIgnoreCase) < 0)
            {
                found = hWnd;
                return false;
            }
            browserHwnds.Add(hWnd);
            return true;
        }, IntPtr.Zero);

        if (found != IntPtr.Zero)
        {
            ForceForegroundWindow(found);
            return true;
        }

        // ค้นหาแท็บ iCheck ที่เปิดค้างอยู่เบื้องหลังใน Chrome / Brave / Edge แล้วสลับไปที่แท็บนั้นทันทีโดยไม่เปิดแท็บซ้ำ
        foreach (IntPtr bHwnd in browserHwnds)
        {
            try
            {
                var winEl = AutomationElement.FromHandle(bHwnd);
                if (winEl == null) continue;
                var tabs = winEl.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem));
                foreach (AutomationElement tab in tabs)
                {
                    string tabName = "";
                    try { tabName = tab.Current.Name ?? ""; } catch { continue; }
                    if (tabName.IndexOf("iCheck", StringComparison.OrdinalIgnoreCase) < 0) continue;

                    ForceForegroundWindow(bHwnd);
                    bool switched = false;
                    try
                    {
                        object selObj;
                        if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out selObj))
                        {
                            ((SelectionItemPattern)selObj).Select();
                            switched = true;
                        }
                    }
                    catch { }
                    if (!switched)
                    {
                        try
                        {
                            object invObj;
                            if (tab.TryGetCurrentPattern(InvokePattern.Pattern, out invObj))
                            {
                                ((InvokePattern)invObj).Invoke();
                                switched = true;
                            }
                        }
                        catch { }
                    }
                    if (switched) return true;
                }
            }
            catch { }
        }
        return false;
    }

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

    public static bool SendClickAtScreenPoint(int x, int y)
    {
        POINT pt = new POINT { X = x, Y = y };
        IntPtr hwnd = WindowFromPoint(pt);
        if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
        if (!ScreenToClient(hwnd, ref pt)) return false;
        IntPtr lParam = MakeLParam(pt.X, pt.Y);
        SendMessage(hwnd, WM_LBUTTONDOWN, (IntPtr)1, lParam);
        Thread.Sleep(12);
        SendMessage(hwnd, WM_LBUTTONUP, IntPtr.Zero, lParam);
        return true;
    }

    public static void ClickPointRestore(int x, int y)
    {
        POINT oldPos;
        bool hasOld = GetCursorPos(out oldPos);
        SetCursorPos(x, y);
        Thread.Sleep(10);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(8);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
        if (hasOld)
        {
            SetCursorPos(oldPos.X, oldPos.Y);
        }
    }

    // แคช element ของหน้าต่าง iTec เพื่อไม่ต้องสแกน UIA tree ซ้ำทุกรอบ (เร็วขึ้น 3-5 เท่า)
    private static int cachedStockHwnd = 0;
    private static AutomationElement cachedStockProdEdit = null;
    private static AutomationElement cachedStockBranchEdit = null;
    private static AutomationElement cachedStockBranchNameEl = null;
    private static AutomationElement cachedStockCatEdit = null;
    private static AutomationElement cachedStockSearchBtn = null;

    private static IntPtr cachedBillTopHwnd = IntPtr.Zero;
    private static IntPtr cachedBillCusEditHwnd = IntPtr.Zero;
    private static IntPtr cachedBillCusNameStaticHwnd = IntPtr.Zero;
    private static IntPtr cachedBillBranchEditHwnd = IntPtr.Zero;
    private static IntPtr cachedBillDocNoEditHwnd = IntPtr.Zero;
    private static IntPtr cachedBillCusRefEditHwnd = IntPtr.Zero;
    private static IntPtr cachedBillPayGridHwnd = IntPtr.Zero;
    private static IntPtr cachedBillListGridHwnd = IntPtr.Zero;
    private static IntPtr cachedBillProdGridHwnd = IntPtr.Zero;

    private class CachedBillEntry
    {
        public DateTime SavedAt;
        public SellBillResult Data;
    }
    private static readonly Dictionary<string, CachedBillEntry> billMemoryCache = new Dictionary<string, CachedBillEntry>(StringComparer.OrdinalIgnoreCase);
    private const int BILL_CACHE_TTL_MS = 120000; // แคชบิล 2 นาที สลับดูบิลเดิมได้ใน <5ms โดยไม่ปลุก iTec
    private static string activeITecBillQuery = "";
    private static string activeITecBillBranch = "";
    private static string lastServedBillQuery = "";
    private static string lastServedBillBranch = "";

    private static DataObject BackupClipboard()
    {
        try
        {
            var src = Clipboard.GetDataObject();
            if (src == null) return null;
            string[] formats = src.GetFormats(false);
            if (formats == null || formats.Length == 0) return null;
            var copy = new DataObject();
            bool hasAny = false;
            foreach (string fmt in formats)
            {
                try
                {
                    object val = src.GetData(fmt, false);
                    if (val != null)
                    {
                        copy.SetData(fmt, false, val);
                        hasAny = true;
                    }
                }
                catch { }
            }
            return hasAny ? copy : null;
        }
        catch { return null; }
    }

    private static void RestoreClipboard(DataObject snapshot)
    {
        if (snapshot == null) return;
        try { Clipboard.SetDataObject(snapshot, true); } catch { }
    }

    private static IntPtr FindSellBillHwnd()
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            string title = GetWinText(hWnd);
            if (string.IsNullOrEmpty(title)) return true;
            if (title.IndexOf("Sell Bill View", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("แสดงรายการขายสินค้าแบบบิล", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    private static bool IsDescendantOf(IntPtr hwnd, IntPtr ancestor)
    {
        IntPtr cur = hwnd;
        for (int depth = 0; depth < 12 && cur != IntPtr.Zero; depth++)
        {
            if (cur == ancestor) return true;
            cur = GetParent(cur);
        }
        return false;
    }

    private static void EnsureBillControlsCached(IntPtr billHwnd)
    {
        if (cachedBillTopHwnd == billHwnd &&
            IsWindow(billHwnd) &&
            cachedBillCusEditHwnd != IntPtr.Zero && IsWindow(cachedBillCusEditHwnd) &&
            cachedBillListGridHwnd != IntPtr.Zero && IsWindow(cachedBillListGridHwnd) &&
            cachedBillProdGridHwnd != IntPtr.Zero && IsWindow(cachedBillProdGridHwnd) &&
            cachedBillPayGridHwnd != IntPtr.Zero && IsWindow(cachedBillPayGridHwnd) &&
            (cachedBillBranchEditHwnd == IntPtr.Zero || IsWindow(cachedBillBranchEditHwnd)))
        {
            return;
        }

        cachedBillTopHwnd = billHwnd;
        cachedBillCusEditHwnd = IntPtr.Zero;
        cachedBillCusNameStaticHwnd = IntPtr.Zero;
        cachedBillBranchEditHwnd = IntPtr.Zero;
        cachedBillDocNoEditHwnd = IntPtr.Zero;
        cachedBillCusRefEditHwnd = IntPtr.Zero;
        cachedBillPayGridHwnd = IntPtr.Zero;
        cachedBillListGridHwnd = IntPtr.Zero;
        cachedBillProdGridHwnd = IntPtr.Zero;

        var children = new List<ChildWinInfo>();
        EnumChildWindows(billHwnd, delegate(IntPtr hChild, IntPtr lParam)
        {
            RECT r;
            GetWindowRect(hChild, out r);
            children.Add(new ChildWinInfo
            {
                Hwnd = hChild,
                Parent = GetParent(hChild),
                ClassName = GetWinClass(hChild),
                Text = GetWinText(hChild),
                Rect = r,
                Visible = IsWindowVisible(hChild)
            });
            return true;
        }, IntPtr.Zero);

        ChildWinInfo cusLbl = null;
        ChildWinInfo branchLbl = null;
        ChildWinInfo docNoLbl = null;
        ChildWinInfo cusRefLbl = null;
        ChildWinInfo payLbl = null;

        foreach (var c in children)
        {
            if (!c.Visible) continue;
            string clean = (c.Text ?? "").Replace("&", "").Trim();
            if (string.IsNullOrEmpty(clean)) continue;
            if (cusLbl == null && clean.Equals("Customer Code", StringComparison.OrdinalIgnoreCase))
            {
                cusLbl = c;
            }
            else if (branchLbl == null && clean.Equals("Branch", StringComparison.OrdinalIgnoreCase))
            {
                branchLbl = c;
            }
            else if (docNoLbl == null && clean.Equals("DocNo", StringComparison.OrdinalIgnoreCase))
            {
                docNoLbl = c;
            }
            else if (cusRefLbl == null && (clean.Equals("Cus Ref.", StringComparison.OrdinalIgnoreCase) || clean.Equals("Cus Ref", StringComparison.OrdinalIgnoreCase)))
            {
                cusRefLbl = c;
            }
            else if (payLbl == null && clean.IndexOf("รายละเอียดการชำระเงิน", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                payLbl = c;
            }
        }

        Func<ChildWinInfo, int, IntPtr> findEditNearLabel = delegate(ChildWinInfo lbl, int maxDx)
        {
            if (lbl == null) return IntPtr.Zero;
            double lblMidY = lbl.Rect.Top + lbl.Rect.Height / 2.0;
            int bestDx = int.MaxValue;
            IntPtr bestH = IntPtr.Zero;
            foreach (var c in children)
            {
                if (!c.Visible || c.ClassName.IndexOf("EDIT", StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (c.Rect.Width < 15 || c.Rect.Height < 10) continue;
                double midY = c.Rect.Top + c.Rect.Height / 2.0;
                if (Math.Abs(midY - lblMidY) > 18) continue;
                int dx = c.Rect.Left - lbl.Rect.Right;
                if (dx < -8 || dx > maxDx) continue;
                if (dx < bestDx)
                {
                    bestDx = dx;
                    bestH = c.Hwnd;
                }
            }
            return bestH;
        };
        cachedBillDocNoEditHwnd = findEditNearLabel(docNoLbl, 140);
        cachedBillCusRefEditHwnd = findEditNearLabel(cusRefLbl, 140);

        // 1) Customer Code EDIT right of Customer &Code label
        if (cusLbl != null)
        {
            double lblMidY = cusLbl.Rect.Top + cusLbl.Rect.Height / 2.0;
            int bestDx = int.MaxValue;
            ChildWinInfo bestEdit = null;
            foreach (var c in children)
            {
                if (!c.Visible || c.ClassName.IndexOf("EDIT", StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (c.Rect.Width < 20 || c.Rect.Height < 10) continue;
                double midY = c.Rect.Top + c.Rect.Height / 2.0;
                if (Math.Abs(midY - lblMidY) > 18) continue;
                int dx = c.Rect.Left - cusLbl.Rect.Right;
                if (dx < -8 || dx > 260) continue;
                if (dx < bestDx)
                {
                    bestDx = dx;
                    bestEdit = c;
                }
            }
            if (bestEdit != null)
            {
                cachedBillCusEditHwnd = bestEdit.Hwnd;
                // Find Customer Name static right of cusEdit for fast polling after Enter
                double edMidY = bestEdit.Rect.Top + bestEdit.Rect.Height / 2.0;
                int bestNameDx = int.MaxValue;
                foreach (var c in children)
                {
                    if (!c.Visible || c.Hwnd == bestEdit.Hwnd) continue;
                    if (c.ClassName.IndexOf("STATIC", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    if (c.Rect.Width < 60 || c.Rect.Height < 10) continue;
                    double midY = c.Rect.Top + c.Rect.Height / 2.0;
                    if (Math.Abs(midY - edMidY) > 18) continue;
                    int dx = c.Rect.Left - bestEdit.Rect.Right;
                    if (dx < -4 || dx > 160) continue;
                    if (dx < bestNameDx)
                    {
                        bestNameDx = dx;
                        cachedBillCusNameStaticHwnd = c.Hwnd;
                    }
                }
            }
        }

        // 2) Branch EDIT right of &Branch label
        if (branchLbl != null)
        {
            double lblMidY = branchLbl.Rect.Top + branchLbl.Rect.Height / 2.0;
            int bestDx = int.MaxValue;
            foreach (var c in children)
            {
                if (!c.Visible || c.ClassName.IndexOf("EDIT", StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (c.Rect.Width < 15 || c.Rect.Height < 10) continue;
                double midY = c.Rect.Top + c.Rect.Height / 2.0;
                if (Math.Abs(midY - lblMidY) > 18) continue;
                int dx = c.Rect.Left - branchLbl.Rect.Right;
                if (dx < -8 || dx > 160) continue;
                if (dx < bestDx)
                {
                    bestDx = dx;
                    cachedBillBranchEditHwnd = c.Hwnd;
                }
            }
        }

        // 3) Visible direct-child GridEX panes of Sell Bill View
        var directGrids = new List<ChildWinInfo>();
        foreach (var c in children)
        {
            if (!c.Visible || c.Parent != billHwnd) continue;
            if (c.ClassName.IndexOf("Window.8", StringComparison.OrdinalIgnoreCase) < 0) continue;
            if (c.Rect.Width < 120 || c.Rect.Height < 60) continue;
            if (cachedBillCusEditHwnd != IntPtr.Zero && IsDescendantOf(cachedBillCusEditHwnd, c.Hwnd)) continue;
            if (cachedBillBranchEditHwnd != IntPtr.Zero && IsDescendantOf(cachedBillBranchEditHwnd, c.Hwnd)) continue;
            directGrids.Add(c);
        }

        // 3a) Payment Details grid directly below "รายละเอียดการชำระเงิน"
        ChildWinInfo payGrid = null;
        if (payLbl != null)
        {
            int bestDy = int.MaxValue;
            foreach (var g in directGrids)
            {
                int dy = g.Rect.Top - payLbl.Rect.Bottom;
                if (dy < -12 || dy > 80) continue;
                if (g.Rect.Right < payLbl.Rect.Left || g.Rect.Left > payLbl.Rect.Right + 150) continue;
                int absDy = Math.Abs(dy);
                if (absDy < bestDy)
                {
                    bestDy = absDy;
                    payGrid = g;
                }
            }
        }
        if (payGrid != null)
        {
            cachedBillPayGridHwnd = payGrid.Hwnd;
        }

        // 3b) Remaining two large visible direct-child GridEX panes, ordered by Y (top = Bill List, bottom = Products)
        var remaining = new List<ChildWinInfo>();
        foreach (var g in directGrids)
        {
            if (payGrid != null && g.Hwnd == payGrid.Hwnd) continue;
            if (g.Rect.Width >= 180 && g.Rect.Height >= 80)
            {
                remaining.Add(g);
            }
        }

        // If more than 2 remain, prefer panes with largest area (GridEX panes dominate the viewport)
        if (remaining.Count > 2)
        {
            remaining.Sort(delegate(ChildWinInfo a, ChildWinInfo b)
            {
                long areaA = (long)a.Rect.Width * a.Rect.Height;
                long areaB = (long)b.Rect.Width * b.Rect.Height;
                return areaB.CompareTo(areaA);
            });
            remaining = remaining.GetRange(0, 2);
        }

        remaining.Sort(delegate(ChildWinInfo a, ChildWinInfo b)
        {
            return a.Rect.Top.CompareTo(b.Rect.Top);
        });

        if (remaining.Count >= 1) cachedBillListGridHwnd = remaining[0].Hwnd;
        if (remaining.Count >= 2) cachedBillProdGridHwnd = remaining[1].Hwnd;
    }

    private static bool SetEditTextWin32(IntPtr topHwnd, IntPtr editHwnd, string text)
    {
        if (editHwnd == IntPtr.Zero || !IsWindow(editHwnd)) return false;
        string val = text ?? "";
        SendMessage(editHwnd, WM_SETTEXT, IntPtr.Zero, val);
        string after = GetEditTextWin32(editHwnd);
        if (after == val)
        {
            FocusControlWin32(topHwnd, editHwnd);
            return true;
        }

        // Fallback: UIA ValuePattern.SetValue (still zero-mouse)
        try
        {
            var el = AutomationElement.FromHandle(editHwnd);
            if (el != null)
            {
                object patObj;
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out patObj))
                {
                    var vp = (ValuePattern)patObj;
                    if (!vp.Current.IsReadOnly)
                    {
                        vp.SetValue(val);
                        after = GetEditTextWin32(editHwnd);
                        if (after == val)
                        {
                            FocusControlWin32(topHwnd, editHwnd);
                            return true;
                        }
                    }
                }
            }
        }
        catch { }
        return false;
    }

    private static void ActivateGridByHwnd(IntPtr topHwnd, IntPtr gridHwnd)
    {
        if (gridHwnd == IntPtr.Zero || !IsWindow(gridHwnd)) return;
        IntPtr lParam = MakeLParam(40, 40);
        SendMessage(gridHwnd, WM_LBUTTONDOWN, (IntPtr)1, lParam);
        SendMessage(gridHwnd, WM_LBUTTONUP, IntPtr.Zero, lParam);
        FocusControlWin32(topHwnd, gridHwnd);
    }

    private static string CopyGridByHwnd(IntPtr topHwnd, IntPtr gridHwnd)
    {
        if (gridHwnd == IntPtr.Zero || !IsWindow(gridHwnd)) return "";
        for (int attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                Clipboard.Clear();
                break;
            }
            catch { Thread.Sleep(10); }
        }
        ActivateGridByHwnd(topHwnd, gridHwnd);
        Thread.Sleep(20);
        SendCtrlKey(0x41); // Ctrl+A
        Thread.Sleep(25);
        SendCtrlKey(0x43); // Ctrl+C
        for (int i = 0; i < 30; i++)
        {
            Thread.Sleep(10);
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
            if (hwnd != IntPtr.Zero && IsWindow(hwnd))
            {
                if (IsIconic(hwnd))
                {
                    ShowWindow(hwnd, SW_RESTORE);
                    var swRestore = Stopwatch.StartNew();
                    while (swRestore.ElapsedMilliseconds < 240)
                    {
                        RECT wr;
                        if (GetWindowRect(hwnd, out wr) && wr.Left > -10000 && wr.Width > 200) break;
                        Thread.Sleep(15);
                    }
                }
                ForceForegroundWindow(hwnd);
                Thread.Sleep(35);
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
                    int sx = (int)(sr.Left + sr.Width / 2.0);
                    int sy = (int)(sr.Top + sr.Height / 2.0);
                    if (!SendClickAtScreenPoint(sx, sy))
                    {
                        ClickPointRestore(sx, sy);
                    }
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
                try { editEl.SetFocus(); } catch { }
                SendClickAtScreenPoint(cx, cy);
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

    private static void ClearClipboardSafe()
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
    }

    private static string TryReadClipboardGridText(int maxPolls, int delayMs)
    {
        for (int i = 0; i < maxPolls; i++)
        {
            Thread.Sleep(delayMs);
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

    private static string CopyGridAtPoint(int x, int y)
    {
        // 1) Cursor-free click via SendMessage -> Ctrl+A -> Ctrl+C
        ClearClipboardSafe();
        if (SendClickAtScreenPoint(x, y))
        {
            Thread.Sleep(45);
            SendCtrlKey(0x41); // Ctrl+A
            Thread.Sleep(45);
            SendCtrlKey(0x43); // Ctrl+C
            string txt = TryReadClipboardGridText(14, 25);
            if (!string.IsNullOrWhiteSpace(txt))
            {
                return txt;
            }
        }

        // 2) Safety fallback: click with instant cursor restore (<20ms) -> Ctrl+A -> Ctrl+C
        ClearClipboardSafe();
        ClickPointRestore(x, y);
        Thread.Sleep(55);
        SendCtrlKey(0x41); // Ctrl+A
        Thread.Sleep(50);
        SendCtrlKey(0x43); // Ctrl+C
        return TryReadClipboardGridText(14, 30);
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
        int idxName = -1, idxNum = -1, idxCostBefore = -1, idxCostAfter = -1, idxSet = -1, idxMin = -1;
        bool foundHeader = false;

        foreach (string rawLine in lines)
        {
            string line = rawLine.TrimEnd('\r', '\n');
            if (string.IsNullOrWhiteSpace(line)) continue;
            string[] cols = line.Split('\t');
            if (cols.Length < 3) continue;

            if (!foundHeader && (line.IndexOf("Name", StringComparison.OrdinalIgnoreCase) >= 0 || line.IndexOf("Number", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                for (int i = 0; i < cols.Length; i++)
                {
                    string h = cols[i].Trim().Trim('"');
                    string hCompact = h.Replace(" ", "").Replace("\t", "");
                    if (h.Equals("Name", StringComparison.OrdinalIgnoreCase) || h.Equals("Product (Name)", StringComparison.OrdinalIgnoreCase)) idxName = i;
                    else if (h.Equals("Number", StringComparison.OrdinalIgnoreCase)) idxNum = i;
                    else if (idxCostBefore < 0 && (
                        hCompact.IndexOf("ราคาทุนล่าสุดก่อน", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        (hCompact.IndexOf("ทุนล่าสุด", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("ก่อน", StringComparison.OrdinalIgnoreCase) >= 0) ||
                        (hCompact.IndexOf("ทุน", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("ก่อน", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("ลดหนี้", StringComparison.OrdinalIgnoreCase) < 0) ||
                        (hCompact.IndexOf("LastCost", StringComparison.OrdinalIgnoreCase) >= 0 && (hCompact.IndexOf("Before", StringComparison.OrdinalIgnoreCase) >= 0 || hCompact.IndexOf("ExVat", StringComparison.OrdinalIgnoreCase) >= 0))
                    )) idxCostBefore = i;
                    else if (idxCostAfter < 0 && (
                        hCompact.IndexOf("ราคาทุนล่าสุดหลัง", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        (hCompact.IndexOf("ทุนล่าสุด", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("หลัง", StringComparison.OrdinalIgnoreCase) >= 0) ||
                        (hCompact.IndexOf("ทุน", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("หลัง", StringComparison.OrdinalIgnoreCase) >= 0 && hCompact.IndexOf("ลดหนี้", StringComparison.OrdinalIgnoreCase) < 0) ||
                        (hCompact.IndexOf("LastCost", StringComparison.OrdinalIgnoreCase) >= 0 && (hCompact.IndexOf("After", StringComparison.OrdinalIgnoreCase) >= 0 || hCompact.IndexOf("IncVat", StringComparison.OrdinalIgnoreCase) >= 0))
                    )) idxCostAfter = i;
                    else if (idxSet < 0 && (h.Equals("Set Price1", StringComparison.OrdinalIgnoreCase) || h.Equals("Set Price", StringComparison.OrdinalIgnoreCase) || h.StartsWith("Set Price", StringComparison.OrdinalIgnoreCase))) idxSet = i;
                    else if (idxMin < 0 && (h.Equals("Min Price1", StringComparison.OrdinalIgnoreCase) || h.Equals("Min Price", StringComparison.OrdinalIgnoreCase) || h.StartsWith("Min Price", StringComparison.OrdinalIgnoreCase))) idxMin = i;
                }
                if (idxName >= 0 || idxNum >= 0)
                {
                    foundHeader = true;
                    continue;
                }
            }

            string name = (idxName >= 0 && idxName < cols.Length) ? cols[idxName].Trim().Trim('"') : (cols.Length > 1 ? cols[1].Trim().Trim('"') : "");
            string num = (idxNum >= 0 && idxNum < cols.Length) ? cols[idxNum].Trim().Trim('"') : (cols.Length > 2 ? cols[2].Trim().Trim('"') : "");
            string costBefore = (idxCostBefore >= 0 && idxCostBefore < cols.Length)
                ? cols[idxCostBefore].Trim().Trim('"')
                : ((idxCostBefore < 0 && cols.Length > 3 && idxName != 3 && idxNum != 3 && idxSet != 3 && idxMin != 3) ? cols[3].Trim().Trim('"') : "");
            string costAfter = (idxCostAfter >= 0 && idxCostAfter < cols.Length)
                ? cols[idxCostAfter].Trim().Trim('"')
                : ((idxCostAfter < 0 && cols.Length > 4 && idxName != 4 && idxNum != 4 && idxSet != 4 && idxMin != 4) ? cols[4].Trim().Trim('"') : "");
            string setP = (idxSet >= 0 && idxSet < cols.Length) ? cols[idxSet].Trim().Trim('"') : "";
            string minP = (idxMin >= 0 && idxMin < cols.Length) ? cols[idxMin].Trim().Trim('"') : "";
            if (string.IsNullOrEmpty(name)) continue;

            list.Add(new StockItemSummary
            {
                name = name,
                number = num,
                lastCostBeforeVat = costBefore,
                lastCostAfterVat = costAfter,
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

        IntPtr prevFg = GetForegroundWindow();
        IntPtr stockHwnd = IntPtr.Zero;
        try { stockHwnd = new IntPtr(win.Current.NativeWindowHandle); } catch { }
        bool stockWasIconic = stockHwnd != IntPtr.Zero && IsIconic(stockHwnd);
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

        var prevClip = BackupClipboard();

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

            // คัดลอกตารางผลลัพธ์สต็อก (Name, Number, ทุนล่าสุดก่อน/หลัง Vat, Set Price1, Min Price1)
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
            RestoreClipboard(prevClip);
            if (stockWasIconic && stockHwnd != IntPtr.Zero && IsWindow(stockHwnd))
            {
                ShowWindow(stockHwnd, SW_MINIMIZE);
            }
            if (prevFg != IntPtr.Zero && prevFg != stockHwnd && IsWindow(prevFg))
            {
                ForceForegroundWindow(prevFg);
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

    private static double ParseBillPrice(string priceStr)
    {
        if (string.IsNullOrWhiteSpace(priceStr)) return 0;
        string clean = priceStr.Replace(",", "").Replace("฿", "").Trim();
        double val;
        return double.TryParse(clean, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out val) ? val : 0;
    }

    private static int PickMainBillIndex(List<SellBillSummary> bills)
    {
        if (bills == null || bills.Count == 0) return 0;
        for (int i = 0; i < bills.Count; i++)
        {
            var b = bills[i];
            bool isClaimBranch = (b.branch ?? "").IndexOf("เคลม", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!isClaimBranch && ParseBillPrice(b.totalPrice) > 0) return i;
        }
        for (int i = 0; i < bills.Count; i++)
        {
            if (ParseBillPrice(bills[i].totalPrice) > 0) return i;
        }
        return 0;
    }

    public static SellBillResult FetchSellBill(string query, int billIndex = -1, bool skipSearch = false, string branchCode = "", bool restorePrevWindow = true, bool forceRefresh = false)
    {
        string normQ = (query ?? "").Trim();
        string normQLower = normQ.ToLowerInvariant();
        string normBr = (branchCode ?? "").Trim();
        string cacheKey = normQLower + "|" + normBr + "|" + billIndex;
        if (!forceRefresh && !string.IsNullOrEmpty(normQ))
        {
            CachedBillEntry hit;
            if (billMemoryCache.TryGetValue(cacheKey, out hit) && (DateTime.UtcNow - hit.SavedAt).TotalMilliseconds <= BILL_CACHE_TTL_MS && hit.Data != null && hit.Data.ok)
            {
                lastServedBillQuery = normQ;
                lastServedBillBranch = normBr;
                return hit.Data;
            }
        }

        // Prevent cross-customer scrape: if skipSearch is requested for a customer/branch that is not currently loaded in iTec, force a live search first
        if (skipSearch && !string.IsNullOrEmpty(normQ))
        {
            bool iTecSynced = !string.IsNullOrEmpty(activeITecBillQuery) &&
                              activeITecBillQuery == normQLower &&
                              (string.IsNullOrEmpty(normBr) || activeITecBillBranch == normBr);
            if (!iTecSynced)
            {
                skipSearch = false;
            }
        }

        bool isSameCustomer = !string.IsNullOrEmpty(activeITecBillQuery) &&
                              activeITecBillQuery == normQLower &&
                              (string.IsNullOrEmpty(normBr) || activeITecBillBranch == normBr);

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
        IntPtr billHwnd = FindSellBillHwnd();
        if (billHwnd == IntPtr.Zero || !IsWindow(billHwnd))
        {
            res.error = "ไม่พบหน้าต่าง iTec \"แสดงรายการขายสินค้าแบบบิล (Sell Bill View)\" กรุณาเปิดหน้านี้ใน iTec ก่อนครับ";
            return res;
        }

        IntPtr prevFg = GetForegroundWindow();
        bool wasIconic = IsIconic(billHwnd);

        var prevClip = BackupClipboard();

        try
        {
            if (wasIconic)
            {
                ShowWindow(billHwnd, SW_RESTORE);
                var swRestore = Stopwatch.StartNew();
                while (swRestore.ElapsedMilliseconds < 240)
                {
                    RECT wr;
                    if (GetWindowRect(billHwnd, out wr) && wr.Left > -10000 && wr.Width > 200) break;
                    Thread.Sleep(15);
                }
            }
            ForceForegroundWindow(billHwnd);
            Thread.Sleep(25);

            EnsureBillControlsCached(billHwnd);

            if (!skipSearch && !string.IsNullOrWhiteSpace(branchCode))
            {
                if (cachedBillBranchEditHwnd != IntPtr.Zero && IsWindow(cachedBillBranchEditHwnd))
                {
                    string targetBr = branchCode.Trim();
                    if (GetEditTextWin32(cachedBillBranchEditHwnd).Trim() != targetBr)
                    {
                        SetEditTextWin32(billHwnd, cachedBillBranchEditHwnd, targetBr);
                        SendSingleKey(VK_TAB);
                        Thread.Sleep(30);
                    }
                }
            }

            string beforeBillsRaw = "";
            if (!skipSearch)
            {
                if (cachedBillCusEditHwnd == IntPtr.Zero || !IsWindow(cachedBillCusEditHwnd))
                {
                    res.error = "ไม่พบช่อง Customer Code ในหน้า Sell Bill View";
                    return res;
                }

                if (cachedBillListGridHwnd != IntPtr.Zero && IsWindow(cachedBillListGridHwnd))
                {
                    beforeBillsRaw = CopyGridByHwnd(billHwnd, cachedBillListGridHwnd);
                }

                // เคลียร์ช่อง DocNo / Cus Ref. ที่อาจค้างอยู่ก่อนค้นหา เพื่อไม่ให้กรองจนหาบิลลูกค้าไม่เจอ
                if (cachedBillDocNoEditHwnd != IntPtr.Zero && IsWindow(cachedBillDocNoEditHwnd) && !string.IsNullOrWhiteSpace(GetEditTextWin32(cachedBillDocNoEditHwnd)))
                {
                    SetEditTextWin32(billHwnd, cachedBillDocNoEditHwnd, "");
                }
                if (cachedBillCusRefEditHwnd != IntPtr.Zero && IsWindow(cachedBillCusRefEditHwnd) && !string.IsNullOrWhiteSpace(GetEditTextWin32(cachedBillCusRefEditHwnd)))
                {
                    SetEditTextWin32(billHwnd, cachedBillCusRefEditHwnd, "");
                }

                string cleanQuery = (query ?? "").Trim();
                string beforeName = cachedBillCusNameStaticHwnd != IntPtr.Zero ? GetWinText(cachedBillCusNameStaticHwnd).Trim() : "";

                if (!SetEditTextWin32(billHwnd, cachedBillCusEditHwnd, cleanQuery))
                {
                    res.error = "ไม่สามารถกรอกช่อง Customer Code ได้ (หยุดค้นหาเพื่อกัน iTec ค้าง)";
                    return res;
                }
                string typedCode = GetEditTextWin32(cachedBillCusEditHwnd).Trim();
                if (string.IsNullOrWhiteSpace(typedCode))
                {
                    res.error = "ช่อง Customer Code ยังว่างหลังวางข้อความ (หยุดค้นหาเพื่อกัน iTec ค้าง)";
                    return res;
                }

                FocusControlWin32(billHwnd, cachedBillCusEditHwnd);
                SendSingleKey(VK_RETURN);

                // Smart polling ทุก 15ms สูงสุด 220ms รอ iTec แปลงรหัสลูกค้า/ชื่อลูกค้า
                var swEnter = Stopwatch.StartNew();
                while (swEnter.ElapsedMilliseconds < 220)
                {
                    Thread.Sleep(15);
                    string curCode = GetEditTextWin32(cachedBillCusEditHwnd).Trim();
                    string curName = cachedBillCusNameStaticHwnd != IntPtr.Zero ? GetWinText(cachedBillCusNameStaticHwnd).Trim() : "";
                    if (curCode != typedCode || (!string.IsNullOrEmpty(curName) && curName != beforeName))
                    {
                        Thread.Sleep(15);
                        break;
                    }
                }

                if (cachedBillCusNameStaticHwnd != IntPtr.Zero)
                {
                    res.customerLabel = GetWinText(cachedBillCusNameStaticHwnd).Trim();
                }

                // Safety Guard เด็ดขาด: ห้ามกด F12 เด็ดขาดถ้าช่อง Customer Code ว่างหรือสั้นกว่า 3 ตัวอักษร (ป้องกัน iTec ค้นหาบิลทั้งหมดจนค้าง)
                string afterCode = GetEditTextWin32(cachedBillCusEditHwnd).Trim();
                if (string.IsNullOrWhiteSpace(afterCode) || afterCode.Length < 3)
                {
                    res.error = "ไม่พบ \"" + cleanQuery + "\" ในช่อง Customer Code ของ iTec (หยุดค้นหาอัตโนมัติเพื่อไม่ให้ iTec ค้าง)";
                    return res;
                }

                // 2) กด F12 เพื่อค้นหา แล้ว Smart-Wait จนกว่าตารางบิลจะเปลี่ยน (ไวกว่า Sleep คงที่)
                SendSingleKey(VK_F12);
                Thread.Sleep(90);
            }

            // 3) ตรวจสอบว่าพบ HWND ของตาราง GridEX ทั้ง 3 ส่วน
            if (cachedBillListGridHwnd == IntPtr.Zero || cachedBillProdGridHwnd == IntPtr.Zero)
            {
                cachedBillTopHwnd = IntPtr.Zero;
                EnsureBillControlsCached(billHwnd);
            }
            if (cachedBillListGridHwnd == IntPtr.Zero || cachedBillProdGridHwnd == IntPtr.Zero)
            {
                res.error = "ไม่พบตารางบิลหรือตารางสินค้าในหน้า Sell Bill View";
                return res;
            }

            // ดึงรายชื่อบิลทั้งหมดในตารางกลาง (Zero-Mouse + Smart Change-Detection)
            string billsRaw = CopyGridByHwnd(billHwnd, cachedBillListGridHwnd);
            bool gridChanged = !string.IsNullOrEmpty(billsRaw) && billsRaw != beforeBillsRaw;
            if (!skipSearch)
            {
                var swSearch = Stopwatch.StartNew();
                while (swSearch.ElapsedMilliseconds < 1500)
                {
                    var parsedNow = ParseBillSummaries(billsRaw);
                    gridChanged = !string.IsNullOrEmpty(billsRaw) && billsRaw != beforeBillsRaw;
                    if (parsedNow.Count > 0 && (gridChanged || string.IsNullOrEmpty(beforeBillsRaw))) break;
                    Thread.Sleep(40);
                    billsRaw = CopyGridByHwnd(billHwnd, cachedBillListGridHwnd);
                }
                gridChanged = !string.IsNullOrEmpty(billsRaw) && billsRaw != beforeBillsRaw;
                if (!isSameCustomer && !string.IsNullOrEmpty(beforeBillsRaw) && !gridChanged)
                {
                    res.error = "iTec ยังโหลดบิลใหม่ไม่ทัน (ตารางยังแสดงบิลเดิม) กรุณาลองใหม่อีกครั้ง";
                    return res;
                }
            }
            res.bills = ParseBillSummaries(billsRaw);
            if (!skipSearch && res.bills.Count == 0)
            {
                Thread.Sleep(180);
                billsRaw = CopyGridByHwnd(billHwnd, cachedBillListGridHwnd);
                res.bills = ParseBillSummaries(billsRaw);
            }

            // เลือกแถวบิลที่ต้องการแบบ Zero-Mouse (ถ้า billIndex < 0 ให้เลือกบิลขายหลักที่มียอด > 0 อัตโนมัติ)
            int targetIdx = 0;
            if (res.bills.Count == 1)
            {
                res.selectedBillIndex = 0;
            }
            else if (res.bills.Count > 1)
            {
                ActivateGridByHwnd(billHwnd, cachedBillListGridHwnd);
                Thread.Sleep(25);
                SendCtrlKey(VK_HOME);
                Thread.Sleep(20);
                int desiredIdx = (!skipSearch && billIndex < 0) ? PickMainBillIndex(res.bills) : Math.Max(0, billIndex);
                targetIdx = Math.Max(0, Math.Min(desiredIdx, res.bills.Count - 1));
                res.selectedBillIndex = targetIdx;
                for (int k = 0; k < targetIdx; k++)
                {
                    SendSingleKey(VK_DOWN);
                    Thread.Sleep(25);
                }
                Thread.Sleep(100);
            }

            // 4) คัดลอกตารางสินค้าด้านล่างซ้าย (Zero-Mouse Ctrl+A -> Ctrl+C)
            string prodText = CopyGridByHwnd(billHwnd, cachedBillProdGridHwnd);
            if (string.IsNullOrWhiteSpace(prodText) || prodText.IndexOf('\t') < 0)
            {
                Thread.Sleep(180);
                ActivateGridByHwnd(billHwnd, cachedBillListGridHwnd);
                if (res.bills.Count > 1)
                {
                    Thread.Sleep(25);
                    SendCtrlKey(VK_HOME);
                    Thread.Sleep(20);
                    for (int k = 0; k < targetIdx; k++)
                    {
                        SendSingleKey(VK_DOWN);
                        Thread.Sleep(25);
                    }
                }
                Thread.Sleep(100);
                prodText = CopyGridByHwnd(billHwnd, cachedBillProdGridHwnd);
            }

            // 5) คัดลอกตารางรายละเอียดการชำระเงินด้านล่างขวา (Create Time)
            string payText = cachedBillPayGridHwnd != IntPtr.Zero ? CopyGridByHwnd(billHwnd, cachedBillPayGridHwnd) : "";

            if (string.IsNullOrWhiteSpace(prodText))
            {
                res.error = "ไม่พบรายการสินค้าในบิล (ลองเช็กว่าหน้า Sell Bill View เจอบิลของลูกค้าคนนี้หรือไม่)";
                return res;
            }

            res.ok = true;
            res.productsText = prodText;
            res.paymentText = payText;
            if (!string.IsNullOrEmpty(normQ))
            {
                activeITecBillQuery = normQLower;
                activeITecBillBranch = normBr;
                lastServedBillQuery = normQ;
                lastServedBillBranch = normBr;
                var now = DateTime.UtcNow;
                billMemoryCache[cacheKey] = new CachedBillEntry { SavedAt = now, Data = res };
                string exactKey = normQLower + "|" + normBr + "|" + res.selectedBillIndex;
                billMemoryCache[exactKey] = new CachedBillEntry { SavedAt = now, Data = res };
                if (billMemoryCache.Count > 40) billMemoryCache.Clear();
            }
            return res;
        }
        finally
        {
            RestoreClipboard(prevClip);
            if (wasIconic && IsWindow(billHwnd))
            {
                ShowWindow(billHwnd, SW_MINIMIZE);
            }
            if (restorePrevWindow && prevFg != IntPtr.Zero && prevFg != billHwnd && IsWindow(prevFg))
            {
                ForceForegroundWindow(prevFg);
            }
        }
    }

    // ดึงรายการสินค้าของบิลเคลมหลายใบในรอบเดียวแบบ Zero-Mouse (สำหรับเทียบ S/N ล่าสุดกับบิลหลัก)
    public static ClaimBillsResult FetchClaimBills(int[] billIndices, string expectedQuery = "", string expectedBranch = "")
    {
        var res = new ClaimBillsResult { ok = false, error = "", claims = new List<ClaimBillEntry>() };
        if (billIndices == null || billIndices.Length == 0)
        {
            res.ok = true;
            return res;
        }

        string targetQ = !string.IsNullOrWhiteSpace(expectedQuery) ? expectedQuery.Trim() : lastServedBillQuery;
        string targetBr = !string.IsNullOrWhiteSpace(expectedBranch) ? expectedBranch.Trim() : lastServedBillBranch;
        if (!string.IsNullOrEmpty(targetQ))
        {
            bool iTecSynced = !string.IsNullOrEmpty(activeITecBillQuery) &&
                              activeITecBillQuery == targetQ.ToLowerInvariant() &&
                              (string.IsNullOrEmpty(targetBr) || activeITecBillBranch == targetBr);
            if (!iTecSynced)
            {
                var syncRes = FetchSellBill(targetQ, 0, false, targetBr, false, true);
                if (!syncRes.ok)
                {
                    res.error = !string.IsNullOrEmpty(syncRes.error) ? syncRes.error : "ไม่สามารถซิงก์ข้อมูลลูกค้าใน iTec ก่อนดึงบิลเคลมได้";
                    return res;
                }
            }
        }

        IntPtr billHwnd = FindSellBillHwnd();
        if (billHwnd == IntPtr.Zero || !IsWindow(billHwnd))
        {
            res.error = "ไม่พบหน้าต่าง iTec \"Sell Bill View\"";
            return res;
        }

        IntPtr prevFg = GetForegroundWindow();
        bool wasIconic = IsIconic(billHwnd);
        var prevClip = BackupClipboard();

        try
        {
            if (wasIconic)
            {
                ShowWindow(billHwnd, SW_RESTORE);
                var swRestore = Stopwatch.StartNew();
                while (swRestore.ElapsedMilliseconds < 240)
                {
                    RECT wr;
                    if (GetWindowRect(billHwnd, out wr) && wr.Left > -10000 && wr.Width > 200) break;
                    Thread.Sleep(15);
                }
            }
            ForceForegroundWindow(billHwnd);
            Thread.Sleep(25);

            EnsureBillControlsCached(billHwnd);
            if (cachedBillListGridHwnd == IntPtr.Zero || cachedBillProdGridHwnd == IntPtr.Zero)
            {
                cachedBillTopHwnd = IntPtr.Zero;
                EnsureBillControlsCached(billHwnd);
            }
            if (cachedBillListGridHwnd == IntPtr.Zero || cachedBillProdGridHwnd == IntPtr.Zero)
            {
                res.error = "ไม่พบตารางบิลหรือตารางสินค้าในหน้า Sell Bill View";
                return res;
            }

            int maxCount = Math.Min(billIndices.Length, 10);
            for (int m = 0; m < maxCount; m++)
            {
                int idx = Math.Max(0, billIndices[m]);
                ActivateGridByHwnd(billHwnd, cachedBillListGridHwnd);
                Thread.Sleep(20);
                SendCtrlKey(VK_HOME);
                Thread.Sleep(18);
                for (int k = 0; k < idx; k++)
                {
                    SendSingleKey(VK_DOWN);
                    Thread.Sleep(22);
                }
                Thread.Sleep(95);
                string pText = CopyGridByHwnd(billHwnd, cachedBillProdGridHwnd);
                res.claims.Add(new ClaimBillEntry { index = idx, productsText = pText ?? "" });
            }

            res.ok = true;
            return res;
        }
        finally
        {
            RestoreClipboard(prevClip);
            if (wasIconic && IsWindow(billHwnd))
            {
                ShowWindow(billHwnd, SW_MINIMIZE);
            }
            if (prevFg != IntPtr.Zero && prevFg != billHwnd && IsWindow(prevFg))
            {
                ForceForegroundWindow(prevFg);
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

$script:crashLogPath = Join-Path (Join-Path $env:APPDATA 'OneClickITec') 'crash.log'
function Write-BridgeCrashLog {
    param([string]$Context, $ExceptionObj)
    try {
        $dir = Split-Path -Parent $script:crashLogPath
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        $msg = if ($null -ne $ExceptionObj) { $ExceptionObj.ToString() } else { 'Unknown error' }
        $line = "[{0}] {1}: {2}`r`n" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Context, $msg
        [System.IO.File]::AppendAllText($script:crashLogPath, $line, [System.Text.Encoding]::UTF8)
    } catch {}
}

function Get-UnixTimeMs {
    return [int64](([DateTime]::UtcNow - [DateTime]'1970-01-01').TotalMilliseconds)
}

try {
    Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @(
        'System.Windows.Forms',
        'System.Drawing',
        'UIAutomationClient',
        'UIAutomationTypes',
        'WindowsBase'
    )
} catch {
    Write-BridgeCrashLog 'Add-Type Startup' $_.Exception
    if (-not $Silent) {
        [System.Windows.Forms.MessageBox]::Show("ไม่สามารถเริ่มต้น One Click iTec ได้`nรายละเอียด: $($_.Exception.Message)`n(บันทึกไว้ที่ $script:crashLogPath)", 'One Click iTec', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
    }
    exit 1
}

# Prevent duplicate instances (per-user session)
$mutexCreated = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\OneClickITecHelperMutex', [ref]$mutexCreated)
if (-not $mutexCreated) {
    if (-not $Silent) {
        Start-Process $bridgeUrl
    }
    exit 0
}

[System.Windows.Forms.Application]::SetUnhandledExceptionMode([System.Windows.Forms.UnhandledExceptionMode]::CatchException)
[System.Windows.Forms.Application]::Add_ThreadException({
    param($s, $e)
    Write-BridgeCrashLog 'WinForms ThreadException' $e.Exception
})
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

$script:settingsDir = Join-Path $env:APPDATA 'OneClickITec'
$script:settingsPath = Join-Path $script:settingsDir 'settings.json'

function Get-StockFeatureEnabled {
    try {
        if (Test-Path $script:settingsPath) {
            $raw = Get-Content $script:settingsPath -Raw -Encoding UTF8
            $obj = $raw | ConvertFrom-Json
            if ($null -ne $obj -and $null -ne $obj.stockEnabled) {
                return [bool]$obj.stockEnabled
            }
        }
    } catch {}
    return $true
}

$script:stockEnabled = (Get-StockFeatureEnabled)

function Set-StockFeatureEnabled([bool]$enabled) {
    $script:stockEnabled = $enabled
    try {
        if (-not (Test-Path $script:settingsDir)) {
            New-Item -ItemType Directory -Path $script:settingsDir -Force | Out-Null
        }
        (@{ stockEnabled = $enabled } | ConvertTo-Json -Compress) | Set-Content -Path $script:settingsPath -Encoding UTF8
    } catch {}
    if ($null -ne $script:miStockEnable) {
        $script:miStockEnable.Checked = $enabled
    }
    if ($null -ne $form -and $form.IsHandleCreated) {
        if ($enabled) {
            $script:hkStatus.f10 = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_F10_STOCK, [ITecNative]::MOD_NOREPEAT, [uint32][System.Windows.Forms.Keys]::F10)
            $script:hkStatus.ctrlShiftF = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F, ([ITecNative]::MOD_CONTROL -bor [ITecNative]::MOD_SHIFT -bor [ITecNative]::MOD_NOREPEAT), [uint32][System.Windows.Forms.Keys]::F)
        } else {
            [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_F10_STOCK) | Out-Null
            [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F) | Out-Null
            $script:hkStatus.f10 = $false
            $script:hkStatus.ctrlShiftF = $false
        }
    }
    if ($null -ne $trayIcon) {
        $trayIcon.Text = if ($enabled) { 'One Click iTec + iCheck (F9 ดึงบิล | F10 เช็กสต็อก)' } else { 'One Click iTec + iCheck (F9 ดึงบิล)' }
    }
    return $script:stockEnabled
}

# System Tray Icon (คลิกซ้าย = เปิด iCheck, คลิกขวา = เมนูเปิด iCheck / Auto-Start / เปิด-ปิดเช็กสต็อก / ปิดโปรแกรม)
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
$script:miStockEnable = New-Object System.Windows.Forms.ToolStripMenuItem('เปิดใช้งาน เช็กสต็อก (F10)')
$script:miStockEnable.CheckOnClick = $true
$script:miStockEnable.Checked = $script:stockEnabled
$script:miStockEnable.Add_Click({
    Set-StockFeatureEnabled $script:miStockEnable.Checked | Out-Null
})
$trayMenu.Items.Add($script:miStockEnable) | Out-Null
$trayMenu.Items.Add('-') | Out-Null
$miExit = $trayMenu.Items.Add('ปิด One Click iTec')
$miExit.Add_Click({ $form.Close() })

$trayIcon = New-Object System.Windows.Forms.NotifyIcon
$trayIcon.Icon = [System.Drawing.SystemIcons]::Application
$trayIcon.Text = if ($script:stockEnabled) { 'One Click iTec + iCheck (F9 ดึงบิล | F10 เช็กสต็อก)' } else { 'One Click iTec + iCheck (F9 ดึงบิล)' }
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
$script:hkStatus = @{ f9 = $false; f10 = $false; ctrlShiftF = $false }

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
    if (-not $script:stockEnabled) { return }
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
            ts = (Get-UnixTimeMs)
            ok = $r.ok
            message = $r.message
            query = $r.query
            branchName = $r.branchName
            items = $r.items
        }
        if ($r.ok) {
            if (-not [ITecNative]::FocusICheckWindow()) {
                Start-Process $bridgeUrl
            }
        } elseif ($r.message) {
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F10)', $r.message, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
        }
    } finally {
        $script:isBusy = $false
    }
}

$script:autoBillSeq = 0
$script:latestAutoBill = $null

$runClipboardBill = {
    if ($script:isBusy) {
        try { $trayIcon.ShowBalloonTip(1500, 'One Click iTec (F9)', 'กำลังดึงบิลอยู่ กรุณารอสักครู่...', [System.Windows.Forms.ToolTipIcon]::Info) } catch {}
        return
    }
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
                ts = (Get-UnixTimeMs)
                ok = $false
                error = 'ไม่พบข้อความในคลิปบอร์ดสำหรับดึงบิล (คัดลอกชื่อ/เบอร์/เลขคำสั่งซื้อก่อนกด F9)'
                query = ''
                productsText = ''
                paymentText = ''
                selectedBillIndex = 0
                bills = @()
            }
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F9)', $script:latestAutoBill.error, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
            return
        }
        # ป้องกันกด F9 ผิดตอนคัดลอกชื่อสินค้ามาเช็กสต็อก -> แจ้งเตือนแทนการเงียบ
        if ([ITecNative]::IsLikelyProductName($clean)) {
            $script:autoBillSeq++
            $script:latestAutoBill = @{
                seq = $script:autoBillSeq
                ts = (Get-UnixTimeMs)
                ok = $false
                error = 'ข้อความในคลิปบอร์ดดูเหมือนชื่อสินค้า (กด F10 เพื่อเช็กสต็อกแทน)'
                query = $clean
                productsText = ''
                paymentText = ''
                selectedBillIndex = 0
                bills = @()
            }
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F9)', $script:latestAutoBill.error, [System.Windows.Forms.ToolTipIcon]::Info) } catch {}
            return
        }
        $billRes = [ITecNative]::FetchSellBill($clean, -1, $false, '', $false)
        $script:autoBillSeq++
        $script:latestAutoBill = @{
            seq = $script:autoBillSeq
            ts = (Get-UnixTimeMs)
            ok = $billRes.ok
            error = $billRes.error
            query = $clean
            customerLabel = $billRes.customerLabel
            productsText = $billRes.productsText
            paymentText = $billRes.paymentText
            selectedBillIndex = $billRes.selectedBillIndex
            bills = $billRes.bills
        }
        if ($billRes.ok) {
            if (-not [ITecNative]::FocusICheckWindow()) {
                Start-Process $bridgeUrl
            }
        } elseif ($billRes.error) {
            try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec (F9)', $billRes.error, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
        }
    } finally {
        $script:isBusy = $false
    }
}

$HOTKEY_F9_BILL = 100
$HOTKEY_F10_STOCK = 101
$HOTKEY_CTRL_SHIFT_F = 102

$form.Add_HotkeyTriggered({
    param($hkId)
    if ($hkId -eq $HOTKEY_F9_BILL) {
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
    $resp.Headers.Add('Access-Control-Allow-Private-Network', 'true')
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
                    stockEnabled = [bool]$script:stockEnabled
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

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/stock-enabled') {
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $en = if ($payload -and $payload.ContainsKey('enabled')) { [bool]$payload['enabled'] } else { $true }
                $cur = Set-StockFeatureEnabled $en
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
                $billIdx = if ($payload -and $payload.ContainsKey('billIndex')) { [int]$payload['billIndex'] } else { -1 }
                $skipSearch = if ($payload -and $payload.ContainsKey('skipSearch')) { [bool]$payload['skipSearch'] } else { $false }
                $billBranch = if ($payload -and $payload.ContainsKey('branch')) { [string]$payload['branch'] } else { '' }
                $forceRef = if ($payload -and $payload.ContainsKey('forceRefresh')) { [bool]$payload['forceRefresh'] } else { $false }
                if (-not $skipSearch -and -not $q.Trim()) {
                    & $sendJson $resp @{ ok = $false; error = 'กรุณาระบุชื่อลูกค้า เบอร์มือถือ หรือเลขคำสั่งซื้อ' } 400
                    return
                }
                $script:isBusy = $true
                try {
                    $billRes = [ITecNative]::FetchSellBill($q.Trim(), $billIdx, $skipSearch, $billBranch, $true, $forceRef)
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

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/trigger-bill') {
                if ($script:isBusy) {
                    & $sendJson $resp @{ ok = $false; busy = $true; error = 'ระบบกำลังดึงบิลอยู่ กรุณารอสักครู่' } 409
                    return
                }
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $q = if ($payload -and $payload.ContainsKey('query')) { [string]$payload['query'] } else { '' }
                $clean = ($q -replace "[\r\n]+", ' ').Trim()
                if (-not $clean) {
                    & $sendJson $resp @{ ok = $false; error = 'ไม่พบเบอร์โทรหรือชื่อลูกค้าสำหรับค้นหา' } 400
                    return
                }
                $script:isBusy = $true
                try {
                    $billRes = [ITecNative]::FetchSellBill($clean, -1, $false, '', $false, $false)
                    $script:autoBillSeq++
                    $script:latestAutoBill = @{
                        seq = $script:autoBillSeq
                        ts = (Get-UnixTimeMs)
                        ok = $billRes.ok
                        error = $billRes.error
                        query = $clean
                        customerLabel = $billRes.customerLabel
                        productsText = $billRes.productsText
                        paymentText = $billRes.paymentText
                        selectedBillIndex = $billRes.selectedBillIndex
                        bills = $billRes.bills
                    }
                    if ($billRes.ok) {
                        if (-not [ITecNative]::FocusICheckWindow()) {
                            Start-Process $bridgeUrl
                        }
                    } elseif ($billRes.error) {
                        try { $trayIcon.ShowBalloonTip(2500, 'One Click iTec', $billRes.error, [System.Windows.Forms.ToolTipIcon]::Warning) } catch {}
                    }
                } finally {
                    $script:isBusy = $false
                }
                & $sendJson $resp @{
                    ok = $billRes.ok
                    error = $billRes.error
                    query = $clean
                    selectedBillIndex = $billRes.selectedBillIndex
                    billsCount = if ($billRes.bills) { $billRes.bills.Count } else { 0 }
                } 200
                return
            }

            if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/fetch-claims') {
                if ($script:isBusy) {
                    & $sendJson $resp @{ ok = $false; busy = $true; error = 'ระบบกำลังทำงานกับ iTec อยู่ กรุณารอสักครู่แล้วลองใหม่' } 409
                    return
                }
                $body = & $readRequestBody $req
                $payload = $serializer.DeserializeObject($body)
                $idxList = @()
                if ($payload -and $payload.ContainsKey('billIndices') -and $null -ne $payload['billIndices']) {
                    foreach ($x in $payload['billIndices']) { $idxList += [int]$x }
                }
                $claimQ = if ($payload -and $payload.ContainsKey('query')) { [string]$payload['query'] } else { '' }
                $claimBr = if ($payload -and $payload.ContainsKey('branch')) { [string]$payload['branch'] } else { '' }
                $script:isBusy = $true
                try {
                    $cRes = [ITecNative]::FetchClaimBills([int[]]$idxList, $claimQ, $claimBr)
                    [ITecNative]::FocusICheckWindow() | Out-Null
                } finally {
                    $script:isBusy = $false
                }
                & $sendJson $resp @{
                    ok = $cRes.ok
                    error = $cRes.error
                    claims = $cRes.claims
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
                    [ITecNative]::FocusICheckWindow() | Out-Null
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
    $script:hkStatus.f9 = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_F9_BILL, [ITecNative]::MOD_NOREPEAT, [uint32][System.Windows.Forms.Keys]::F9)
    if ($script:stockEnabled) {
        $script:hkStatus.f10 = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_F10_STOCK, [ITecNative]::MOD_NOREPEAT, [uint32][System.Windows.Forms.Keys]::F10)
        $script:hkStatus.ctrlShiftF = [ITecNative]::RegisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F, ([ITecNative]::MOD_CONTROL -bor [ITecNative]::MOD_SHIFT -bor [ITecNative]::MOD_NOREPEAT), [uint32][System.Windows.Forms.Keys]::F)
    }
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
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_F9_BILL) | Out-Null
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_F10_STOCK) | Out-Null
    [ITecNative]::UnregisterHotKey($form.Handle, $HOTKEY_CTRL_SHIFT_F) | Out-Null
    try { $mutex.ReleaseMutex() } catch {}
    try { $mutex.Dispose() } catch {}
})

[System.Windows.Forms.Application]::Run($form)
