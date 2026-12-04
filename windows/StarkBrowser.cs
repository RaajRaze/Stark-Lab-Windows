// STARK LAB's browser helper for Windows. It reads and presses things in the default browser's window
// through Windows UI Automation, for the fixed Netflix, YouTube and research commands.
//
// It speaks JSON, one request per line on standard input and one reply per line on standard output.
// Requests carry data only (a search's words, a link's name): nothing in them is ever run as code.
// Page work is done only when the window in front belongs to the user's default browser.
//
// Written for the C# 5 compiler that comes with the .NET Framework 4, so every Windows 10 and 11 PC
// can run it. Compiled when the app is built (see .github/workflows/build.yml).

using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using Microsoft.Win32;

static class StarkBrowser
{
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };

    [MTAThread]
    static void Main()
    {
        var utf8 = new UTF8Encoding(false);
        var input = new StreamReader(Console.OpenStandardInput(), utf8);
        var output = new StreamWriter(Console.OpenStandardOutput(), utf8);
        output.AutoFlush = true;
        string line;
        while ((line = input.ReadLine()) != null)
        {
            var reply = new Dictionary<string, object>();
            var clock = Stopwatch.StartNew();
            object id = null;
            try
            {
                var request = Json.Deserialize<Dictionary<string, object>>(line);
                if (request.ContainsKey("id")) id = request["id"];
                Handle(Text(request, "op"), request, reply);
                reply["ok"] = true;
            }
            catch (Exception error)
            {
                reply.Clear();
                reply["ok"] = false;
                reply["error"] = error.Message;
            }
            reply["id"] = id;
            reply["ms"] = clock.ElapsedMilliseconds;
            output.WriteLine(Json.Serialize(reply));
        }
    }

    static void Handle(string op, Dictionary<string, object> request, Dictionary<string, object> reply)
    {
        switch (op)
        {
            case "defaultBrowser":
                reply["browser"] = DefaultBrowser();
                return;
            case "front":
                reply["front"] = Front();
                return;
            case "activate":
                reply["done"] = ActivateDefaultBrowser();
                return;
            case "focus":
                reply["done"] = BringToFront(new IntPtr(Convert.ToInt64(request["hwnd"])));
                return;
            case "address":
                reply["address"] = Address(Page());
                return;
            case "links":
                reply["links"] = Links(Page(), Text(request, "part"), Number(request, "limit", 400));
                return;
            case "find":
                reply["items"] = Find(Page(), Strings(request, "kinds"), Text(request, "within"), Strings(request, "contains"), Number(request, "limit", 300));
                return;
            case "invoke":
                reply["done"] = Invoke(Page(), Text(request, "kind"), Text(request, "name"), Text(request, "url"), Text(request, "within"));
                return;
            case "text":
                reply["text"] = PageText(Page(), Number(request, "limit", 200000));
                return;
            case "search":
                reply["done"] = Search(Text(request, "query"));
                return;
            default:
                throw new Exception("Unknown request.");
        }
    }

    // ---- Reading requests ------------------------------------------------------------------------

    static string Text(Dictionary<string, object> request, string name)
    {
        object value;
        return request.TryGetValue(name, out value) && value != null ? Convert.ToString(value) : "";
    }

    static int Number(Dictionary<string, object> request, string name, int fallback)
    {
        object value;
        return request.TryGetValue(name, out value) && value != null ? Convert.ToInt32(value) : fallback;
    }

    static List<string> Strings(Dictionary<string, object> request, string name)
    {
        object value;
        var list = new List<string>();
        if (request.TryGetValue(name, out value) && value is IEnumerable && !(value is string))
            foreach (var item in (IEnumerable)value) if (item != null) list.Add(Convert.ToString(item));
        return list;
    }

    // ---- The default browser ---------------------------------------------------------------------

    /// The program Windows opens web links with, from the user's choice for https.
    static Dictionary<string, object> DefaultBrowser()
    {
        string progId = null;
        foreach (var key in new[] {
            @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoiceLatest",
            @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice" })
        {
            using (var choice = Registry.CurrentUser.OpenSubKey(key))
            {
                if (choice != null && choice.GetValue("ProgId") != null) { progId = choice.GetValue("ProgId").ToString(); break; }
            }
        }
        var result = new Dictionary<string, object>();
        result["progId"] = progId ?? "";
        string path = "";
        if (progId != null)
        {
            using (var command = Registry.ClassesRoot.OpenSubKey(progId + @"\shell\open\command"))
            {
                var text = command == null ? null : command.GetValue("") as string;
                if (text != null)
                {
                    text = text.Trim();
                    if (text.StartsWith("\"")) { var end = text.IndexOf('"', 1); if (end > 1) path = text.Substring(1, end - 1); }
                    else { var space = text.IndexOf(' '); path = space > 0 ? text.Substring(0, space) : text; }
                }
            }
        }
        result["path"] = path;
        result["exe"] = path.Length > 0 ? Path.GetFileNameWithoutExtension(path).ToLowerInvariant() : "";
        return result;
    }

    static string DefaultExe() { return (string)DefaultBrowser()["exe"]; }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern uint SendInput(uint count, INPUT[] inputs, int size);

    static string ProcessName(IntPtr window)
    {
        uint id;
        GetWindowThreadProcessId(window, out id);
        try { return Process.GetProcessById((int)id).ProcessName.ToLowerInvariant(); } catch { return ""; }
    }

    static Dictionary<string, object> Front()
    {
        var window = GetForegroundWindow();
        var name = ProcessName(window);
        var exe = DefaultExe();
        var result = new Dictionary<string, object>();
        result["process"] = name;
        result["isDefault"] = window != IntPtr.Zero && exe.Length > 0 && name == exe;
        return result;
    }

    /// Windows lets a program bring a window forward only if it has just used the keyboard, so a
    /// lone Alt press is made first. This is the usual way round that rule.
    static bool BringToFront(IntPtr window)
    {
        if (window == IntPtr.Zero) return false;
        if (IsIconic(window)) ShowWindow(window, 9);
        keybd_event(0x12, 0, 0, UIntPtr.Zero);
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(window);
        Thread.Sleep(150);
        return GetForegroundWindow() == window;
    }

    static bool ActivateDefaultBrowser()
    {
        var browser = DefaultBrowser();
        var exe = (string)browser["exe"];
        if (exe.Length == 0) return false;
        if (ProcessName(GetForegroundWindow()) == exe) return true;
        foreach (var process in Process.GetProcessesByName(exe))
            if (process.MainWindowHandle != IntPtr.Zero && BringToFront(process.MainWindowHandle)) return true;
        var path = (string)browser["path"];
        if (!File.Exists(path)) return false;
        Process.Start(new ProcessStartInfo(path) { UseShellExecute = false });
        for (var i = 0; i < 40; i++)
        {
            Thread.Sleep(250);
            if (ProcessName(GetForegroundWindow()) == exe) return true;
        }
        return false;
    }

    // ---- The page ------------------------------------------------------------------------------

    static IntPtr pageWindow = IntPtr.Zero;
    static AutomationElement page = null;

    /// The web page in the front window, which must be the default browser's. Remembered while that
    /// window stays in front, because finding it means walking the browser's own controls.
    static AutomationElement Page()
    {
        var window = GetForegroundWindow();
        var exe = DefaultExe();
        if (window == IntPtr.Zero || exe.Length == 0 || ProcessName(window) != exe)
            throw new Exception("The default browser isn't in front.");
        if (window == pageWindow && page != null)
        {
            try
            {
                // Still there, and still showing a web page (a new tab gives a new one).
                if (!page.Current.BoundingRectangle.IsEmpty && Address(page).Length > 0) return page;
            }
            catch { }
        }
        page = FindPage(window);
        pageWindow = window;
        return page;
    }

    static AutomationElement FindPage(IntPtr window)
    {
        var root = AutomationElement.FromHandle(window);
        // Breadth first, so the page itself is found before anything inside it.
        var walker = TreeWalker.ControlViewWalker;
        var queue = new Queue<AutomationElement>();
        queue.Enqueue(root);
        var visited = 0;
        AutomationElement best = null;
        double bestArea = 0;
        while (queue.Count > 0 && visited < 1500)
        {
            var node = queue.Dequeue();
            visited++;
            if (node.Current.ControlType == ControlType.Document)
            {
                // A visible web page: take it at once.
                if (!node.Current.IsOffscreen && Address(node).Length > 0) return node;
                var area = node.Current.BoundingRectangle.Width * node.Current.BoundingRectangle.Height;
                if (best == null || area > bestArea) { best = node; bestArea = area; }
                continue; // Never look inside a page for another page.
            }
            var child = walker.GetFirstChild(node);
            while (child != null) { queue.Enqueue(child); child = walker.GetNextSibling(child); }
        }
        if (best == null) throw new Exception("The browser isn't showing a page STARK can read.");
        return best;
    }

    static string ValueOf(AutomationElement element, bool cached)
    {
        try
        {
            object pattern;
            if (cached ? element.TryGetCachedPattern(ValuePattern.Pattern, out pattern) : element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
                return cached ? ((ValuePattern)pattern).Cached.Value : ((ValuePattern)pattern).Current.Value;
        }
        catch { }
        return "";
    }

    static string Address(AutomationElement page)
    {
        var value = ValueOf(page, false);
        return value.StartsWith("http") ? value : "";
    }

    static CacheRequest Cache()
    {
        var cache = new CacheRequest();
        cache.Add(AutomationElement.NameProperty);
        cache.Add(AutomationElement.ControlTypeProperty);
        cache.Add(ValuePattern.Pattern);
        cache.Add(ValuePattern.ValueProperty);
        return cache;
    }

    static List<object> Links(AutomationElement page, string part, int limit)
    {
        var list = new List<object>();
        using (Cache().Activate())
        {
            var found = page.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink));
            foreach (AutomationElement link in found)
            {
                var url = ValueOf(link, true);
                if (url.Length == 0 || (part.Length > 0 && url.IndexOf(part, StringComparison.OrdinalIgnoreCase) < 0)) continue;
                var item = new Dictionary<string, object>();
                item["name"] = Trim(link.Cached.Name);
                item["url"] = url;
                list.Add(item);
                if (list.Count >= limit) break;
            }
        }
        return list;
    }

    static ControlType TypeFor(string kind)
    {
        if (kind == "button") return ControlType.Button;
        if (kind == "link") return ControlType.Hyperlink;
        if (kind == "text") return ControlType.Text;
        throw new Exception("Unknown kind of element.");
    }

    static string KindOf(ControlType type)
    {
        if (type == ControlType.Button) return "button";
        if (type == ControlType.Hyperlink) return "link";
        return "text";
    }

    /// The page itself, or each pop-up dialog on it.
    static List<AutomationElement> Places(AutomationElement page, string within)
    {
        var places = new List<AutomationElement>();
        if (within != "dialog") { places.Add(page); return places; }
        var conditions = new List<Condition> {
            new PropertyCondition(AutomationElement.LocalizedControlTypeProperty, "dialog", PropertyConditionFlags.IgnoreCase),
            new PropertyCondition(AutomationElement.LocalizedControlTypeProperty, "alert dialog", PropertyConditionFlags.IgnoreCase) };
        // The ARIA role, where this version of Windows reports it (property 30101).
        var ariaRole = AutomationProperty.LookupById(30101);
        if (ariaRole != null)
        {
            conditions.Add(new PropertyCondition(ariaRole, "dialog", PropertyConditionFlags.IgnoreCase));
            conditions.Add(new PropertyCondition(ariaRole, "alertdialog", PropertyConditionFlags.IgnoreCase));
        }
        foreach (AutomationElement element in page.FindAll(TreeScope.Descendants, new OrCondition(conditions.ToArray()))) places.Add(element);
        return places;
    }

    static List<AutomationElement> Matching(AutomationElement page, List<string> kinds, string within)
    {
        Condition condition = kinds.Count == 1
            ? (Condition)new PropertyCondition(AutomationElement.ControlTypeProperty, TypeFor(kinds[0]))
            : new OrCondition(kinds.Select(k => (Condition)new PropertyCondition(AutomationElement.ControlTypeProperty, TypeFor(k))).ToArray());
        var all = new List<AutomationElement>();
        foreach (var place in Places(page, within))
            foreach (AutomationElement element in place.FindAll(TreeScope.Descendants, condition)) all.Add(element);
        return all;
    }

    static List<object> Find(AutomationElement page, List<string> kinds, string within, List<string> contains, int limit)
    {
        var list = new List<object>();
        if (kinds.Count == 0) return list;
        using (Cache().Activate())
        {
            foreach (var element in Matching(page, kinds, within))
            {
                var name = Trim(element.Cached.Name);
                if (name.Length == 0) continue;
                var lower = name.ToLowerInvariant().Replace('’', '\'');
                if (contains.Count > 0 && !contains.Any(part => part.Length > 0 && lower.Contains(part.ToLowerInvariant()))) continue;
                var item = new Dictionary<string, object>();
                item["name"] = name;
                item["kind"] = KindOf(element.Cached.ControlType);
                list.Add(item);
                if (list.Count >= limit) break;
            }
        }
        return list;
    }

    static bool Invoke(AutomationElement page, string kind, string name, string url, string within)
    {
        var kinds = new List<string> { kind };
        AutomationElement target = null;
        using (Cache().Activate())
        {
            foreach (var element in Matching(page, kinds, within))
            {
                if (url.Length > 0 ? ValueOf(element, true) == url : Trim(element.Cached.Name) == name) { target = element; break; }
            }
        }
        if (target == null) return false;
        target = TreeWalker.ControlViewWalker.Normalize(target) ?? target;
        object pattern;
        if (target.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) { ((InvokePattern)pattern).Invoke(); return true; }
        if (target.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)) { ((SelectionItemPattern)pattern).Select(); return true; }
        return Click(target);
    }

    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }

    /// A click in the middle of the element, only if that spot is the browser window in front.
    static bool Click(AutomationElement element)
    {
        var area = element.Current.BoundingRectangle;
        if (area.IsEmpty || area.Width < 2 || area.Height < 2) return false;
        var point = new POINT { X = (int)(area.X + area.Width / 2), Y = (int)(area.Y + area.Height / 2) };
        var front = GetForegroundWindow();
        if (GetAncestor(WindowFromPoint(point), 2) != front) return false;
        POINT original;
        GetCursorPos(out original);
        SetCursorPos(point.X, point.Y);
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(100);
        SetCursorPos(original.X, original.Y);
        return true;
    }

    static string PageText(AutomationElement page, int limit)
    {
        object pattern;
        try
        {
            if (page.TryGetCurrentPattern(TextPattern.Pattern, out pattern))
            {
                var text = ((TextPattern)pattern).DocumentRange.GetText(limit);
                if (text.Trim().Length > 0) return text;
            }
        }
        catch { }
        // No text pattern: the page's pieces of text, in order.
        var builder = new StringBuilder();
        using (Cache().Activate())
        {
            foreach (AutomationElement element in page.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text)))
            {
                var name = Trim(element.Cached.Name);
                if (name.Length == 0) continue;
                builder.Append(name).Append('\n');
                if (builder.Length >= limit) break;
            }
        }
        return builder.Length > limit ? builder.ToString(0, limit) : builder.ToString();
    }

    // ---- Searching with the browser's own search engine -----------------------------------------

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint Type; public KEYBDINPUT Key; public long Padding; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort Key; public ushort Scan; public uint Flags; public uint Time; public IntPtr Extra; }

    static void Keys(params ushort[] keys)
    {
        foreach (var key in keys) keybd_event((byte)key, 0, 0, UIntPtr.Zero);
        for (var i = keys.Length - 1; i >= 0; i--) keybd_event((byte)keys[i], 0, 2, UIntPtr.Zero);
    }

    /// Types text as characters, not keys, so nothing in it can act as a shortcut.
    static void TypeCharacters(string text)
    {
        var inputs = new List<INPUT>();
        foreach (var character in text)
        {
            inputs.Add(new INPUT { Type = 1, Key = new KEYBDINPUT { Scan = character, Flags = 0x0004 } });
            inputs.Add(new INPUT { Type = 1, Key = new KEYBDINPUT { Scan = character, Flags = 0x0004 | 0x0002 } });
        }
        SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    }

    static bool BrowserInFront() { return ProcessName(GetForegroundWindow()) == DefaultExe(); }

    /// Opens a new tab and searches there, so nothing the user has open is replaced. The words go into
    /// the address bar after "? ", which makes the browser search rather than visit an address.
    static bool Search(string query)
    {
        var words = new string(query.Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (words.Length == 0 || words.Length > 300) return false;
        if (!ActivateDefaultBrowser() || !BrowserInFront()) return false;
        var window = GetForegroundWindow();
        Keys(0x11, 0x54); // Ctrl+T: a new tab, with the cursor in its address bar.
        Thread.Sleep(600);
        if (GetForegroundWindow() != window) return false;
        var focused = AutomationElement.FocusedElement;
        if (focused == null || focused.Current.ControlType != ControlType.Edit) return false;
        var text = "? " + words;
        object pattern;
        var typed = false;
        try
        {
            if (focused.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) && !((ValuePattern)pattern).Current.IsReadOnly)
            {
                ((ValuePattern)pattern).SetValue(text);
                typed = ((ValuePattern)pattern).Current.Value.Contains(words);
            }
        }
        catch { }
        if (!typed)
        {
            TypeCharacters(text);
            Thread.Sleep(200);
        }
        // Enter only if that same address bar, in that same window, still has the cursor.
        if (GetForegroundWindow() != window) return false;
        var still = AutomationElement.FocusedElement;
        if (still == null || still.Current.ControlType != ControlType.Edit) return false;
        Keys(0x0D);
        return true;
    }

    static string Trim(string text)
    {
        if (text == null) return "";
        text = text.Trim();
        return text.Length > 300 ? text.Substring(0, 300) : text;
    }
}
