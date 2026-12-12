// Reads and changes whether a Raycast command is enabled by driving Raycast's
// own launcher and Settings window through the macOS Accessibility API.
//
//   osascript -l JavaScript raycast-settings.js <action> [json]
//
// Prints one JSON object: { "ok": true, "result": ... } or
// { "ok": false, "error": "..." }. Actions:
//
//   permission   -> { trusted, running }: no window is opened
//   check        -> { ok, message }: opens Settings and finds its sidebar
//   is-enabled   { ...cmd, retry? } -> { enabled }: retry first brings Raycast
//                back to the front, as a retried read changes nothing
//   set-enabled  { ...cmd, enabled, current? } -> { changed, enabled }
//   close        -> {}: closes the launcher and the Settings window
//
// cmd is { extension, extensionTitle, command, title, subtitle? }.
//
// AI extensions (subtitle "@name") are listed together on the AI Extensions
// tab of the AI settings page, each with a checkbox that can be read and
// pressed through Accessibility.
//
// Other commands sit on their extension's page, where the checkbox is not
// exposed. Their state is read from root search instead: an enabled command
// is listed there with its subtitle, a disabled one is not. A change is a real
// mouse click on the checkbox, which toggles it, so set-enabled reads first
// and clicks only when the state differs. Pages such as Window Management
// have a "..." menu in place of the checkbox, with a "Disable Command" or
// "Enable Command" item.
//
// Clicks, scrolls and key presses are real input events, so each one is sent
// only while Raycast is the front app with the expected window focused, and a
// click only when the element under the pointer is the intended one. If
// another app comes to the front, the run stops. Opening a Raycast window
// also requires Raycast to be in front already, so a run never takes focus
// back from an app the user switched to. Only the check action brings
// Raycast to the front, at the start of a run.

ObjC.import('Foundation');
ObjC.import('ApplicationServices');
ObjC.import('AppKit');
ObjC.import('CoreGraphics');

const BUNDLE_ID = 'com.raycast.macos';
const LAUNCHER = 'Main Window';
const SETTINGS = 'Settings';
const ESCAPE = 53;

function fail(message) {
  throw new Error(message);
}

// Polls fn until it returns something truthy or the timeout (seconds) ends.
function waitFor(fn, timeout, step = 0.05) {
  const end = Date.now() + timeout * 1000;
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() > end) return null;
    delay(step);
  }
}

// Accessibility attributes through the native API: much faster than System
// Events for the hundreds of elements in the Settings window.
function raw(el, name) {
  const ref = Ref();
  return $.AXUIElementCopyAttributeValue(el, $(name), ref) === 0 ? ref[0] : null;
}

function attr(el, name) {
  const value = raw(el, name);
  return value === null ? null : ObjC.unwrap(ObjC.castRefToObject(value));
}

function text(el, name) {
  const value = attr(el, name);
  return typeof value === 'string' ? value : '';
}

function element(el, name) {
  const value = raw(el, name);
  return value === null ? null : ObjC.castRefToObject(value);
}

function children(el, name = 'AXChildren') {
  const value = raw(el, name);
  if (value === null) return [];
  const list = ObjC.castRefToObject(value);
  const out = [];
  for (let i = 0; i < list.count; i++) out.push(list.objectAtIndex(i));
  return out;
}

// AXPosition and AXSize are AXValue structs; their description holds the
// numbers ("x:10.0 y:20.0" or "w:30.0 h:40.0").
function pair(el, name) {
  const value = raw(el, name);
  if (value === null) return null;
  const description = ObjC.unwrap(ObjC.castRefToObject(value).description);
  const match = /(?:x|w):(-?[\d.]+) (?:y|h):(-?[\d.]+)/.exec(description);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function perform(el, action) {
  return $.AXUIElementPerformAction(el, $(action)) === 0;
}

function findAll(root, test, out = []) {
  if (test(root)) out.push(root);
  for (const child of children(root)) findAll(child, test, out);
  return out;
}

function findFirst(root, test) {
  if (test(root)) return root;
  for (const child of children(root)) {
    const hit = findFirst(child, test);
    if (hit) return hit;
  }
  return null;
}

const role = (el) => text(el, 'AXRole');

function pidOf(el) {
  const ref = Ref();
  return el && $.AXUIElementGetPid(el, ref) === 0 ? ref[0] : -1;
}

const FOCUS_LOST =
  'another app came to the front, so the run stopped before sending more clicks or keys. ' +
  'Run the command again and keep your hands off the mouse and keyboard until it finishes.';

// NSWorkspace does not see app switches from inside osascript, so the front
// app is read through Accessibility. The system-wide focused app is often
// unknown to a fresh process, so only another app named there counts.
function raycastInFront(rc) {
  if (attr(rc.el, 'AXFrontmost') !== true) return false;
  const focused = pidOf(element($.AXUIElementCreateSystemWide(), 'AXFocusedApplication'));
  return focused === -1 || focused === rc.app.processIdentifier;
}

const focusedWindowTitle = (rc) => text(element(rc.el, 'AXFocusedWindow'), 'AXTitle');

function requireFront(rc, windowTitle) {
  if (!raycastInFront(rc)) fail(FOCUS_LOST);
  if (windowTitle && focusedWindowTitle(rc) !== windowTitle) {
    fail(`the Raycast ${windowTitle} window lost focus, so the run stopped before sending more clicks or keys`);
  }
}

// The element under a screen point and its ancestors, innermost first.
function elementsAt(x, y) {
  const ref = Ref();
  if ($.AXUIElementCopyElementAtPosition($.AXUIElementCreateSystemWide(), x, y, ref) !== 0) return [];
  const out = [];
  for (let el = ref[0]; el && out.length < 15; el = element(el, 'AXParent')) out.push(el);
  return out;
}

// Accessibility hands out a new reference on every read, so two references
// are compared by what they describe.
const sameElement = (a, b) =>
  role(a) === role(b) &&
  text(a, 'AXDOMIdentifier') === text(b, 'AXDOMIdentifier') &&
  text(a, 'AXTitle') === text(b, 'AXTitle') &&
  JSON.stringify(pair(a, 'AXPosition')) === JSON.stringify(pair(b, 'AXPosition'));

function click(x, y) {
  for (const type of [$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp]) {
    const event = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), $.kCGMouseButtonLeft);
    $.CGEventPost($.kCGHIDEventTap, event);
    delay(0.08);
  }
}

function pressKey(code) {
  for (const down of [true, false]) {
    $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateKeyboardEvent(null, code, down));
    delay(0.03);
  }
}

// Clicks at (x, y) only if Raycast is in front with windowTitle focused and
// the element under the point, or one of its ancestors, passes isTarget.
function clickOn(rc, windowTitle, [x, y], isTarget, what) {
  requireFront(rc, windowTitle);
  const hits = elementsAt(x, y);
  if (pidOf(hits[0]) !== rc.app.processIdentifier || !hits.some(isTarget)) {
    fail(`${what} is not under the pointer, so the run stopped without clicking`);
  }
  click(x, y);
}

function raycast() {
  const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(BUNDLE_ID);
  if (apps.count === 0) return null;
  const app = apps.objectAtIndex(0);
  return { app, el: $.AXUIElementCreateApplication(app.processIdentifier) };
}

function requireRaycast() {
  if (!$.AXIsProcessTrusted()) {
    fail(
      'this terminal has no Accessibility permission. Allow it in System Settings > ' +
        'Privacy & Security > Accessibility, then run the command again.',
    );
  }
  return raycast() || fail('Raycast is not running. Open Raycast and try again.');
}

function windowTitled(rc, title) {
  return children(rc.el, 'AXWindows').find((w) => text(w, 'AXTitle') === title) || null;
}

// Opens Raycast's menu bar menu and presses the first item whose title passes
// pick. Works whatever hotkey the user set for the launcher.
function pressStatusMenuItem(rc, pick, what) {
  const bar = element(rc.el, 'AXExtrasMenuBar');
  const item = bar && children(bar)[0];
  if (!item) fail('cannot find the Raycast menu bar icon. Show it in Raycast Settings > General and try again.');
  // The press opens the menu but reports an error once the menu takes over,
  // so its result is not checked; a short timeout keeps it from blocking.
  $.AXUIElementSetMessagingTimeout(item, 0.3);
  perform(item, 'AXPress');
  const entry = waitFor(() => {
    const menu = children(item)[0];
    return menu && children(menu).find((m) => pick(text(m, 'AXTitle')));
  }, 3);
  if (!entry) {
    const menu = children(item)[0];
    if (menu) perform(menu, 'AXCancel');
    fail(`cannot find "${what}" in the Raycast menu bar menu`);
  }
  perform(entry, 'AXPress');
}

function openLauncher(rc) {
  const open = windowTitled(rc, LAUNCHER);
  if (open) return open;
  requireFront(rc);
  pressStatusMenuItem(rc, (title) => title === 'Open Raycast', 'Open Raycast');
  return waitFor(() => windowTitled(rc, LAUNCHER), 3) || fail('the Raycast launcher did not open');
}

// Escape clears the search text first, then closes the launcher. The key is
// sent only while the launcher is the focused Raycast window; a launcher that
// lost focus is left to close itself.
function closeLauncher(rc) {
  for (let i = 0; i < 3 && windowTitled(rc, LAUNCHER); i++) {
    if (!raycastInFront(rc) || focusedWindowTitle(rc) !== LAUNCHER) return;
    pressKey(ESCAPE);
    waitFor(() => !windowTitled(rc, LAUNCHER), 0.4);
  }
}

function staticTexts(root) {
  return findAll(root, (el) => role(el) === 'AXStaticText').map((el) => {
    const value = attr(el, 'AXValue');
    return value === null ? '' : String(value);
  });
}

// A result is listed as its title followed by its subtitle: the extension
// title for a command, "@name" for an AI extension.
function listed(texts, title, subtitle) {
  for (let i = 0; i < texts.length - 1; i++) {
    if (texts[i] === title && texts[i + 1] === subtitle) return true;
  }
  return false;
}

function setSearch(field, value) {
  if ($.AXUIElementSetAttributeValue(field, $('AXValue'), $(value)) !== 0) fail('cannot type into the Raycast search field');
}

// Searches the launcher for the title and reports whether the command is
// listed. A command missing from the results is disabled. The results are
// read once they stop changing, so a slow search is not taken for a miss.
// Anything else (the launcher closing, the search text changing, results
// that never settle) is an error, never a "disabled".
function isEnabled(rc, cmd) {
  const subtitle = cmd.subtitle || cmd.extensionTitle;
  const launcher = openLauncher(rc);
  const field = findFirst(launcher, (el) => role(el) === 'AXTextField') || fail('cannot find the search field');
  setSearch(field, '');
  delay(0.1);
  setSearch(field, cmd.title);
  const start = Date.now();
  let previous = null;
  let stable = 0;
  for (;;) {
    delay(0.1);
    if (!windowTitled(rc, LAUNCHER)) fail(`the Raycast launcher closed while searching for ${cmd.title}`);
    if (text(field, 'AXValue') !== cmd.title) fail(`the Raycast search text changed while searching for ${cmd.title}`);
    const texts = staticTexts(launcher);
    if (listed(texts, cmd.title, subtitle)) return true;
    const key = JSON.stringify(texts);
    stable = key === previous ? stable + 1 : 0;
    previous = key;
    const elapsed = Date.now() - start;
    if (elapsed > 700 && stable >= 4) return false;
    if (elapsed > 5000) fail(`the Raycast search results for ${cmd.title} did not settle`);
  }
}

function openSettings(rc, { activate = false } = {}) {
  const open = windowTitled(rc, SETTINGS);
  if (open) return open;
  if (!activate) requireFront(rc);
  closeLauncher(rc);
  pressStatusMenuItem(rc, (title) => title.startsWith('Settings'), 'Settings');
  return waitFor(() => windowTitled(rc, SETTINGS), 5) || fail('the Raycast Settings window did not open');
}

const isMain = (el) => text(el, 'AXSubrole') === 'AXLandmarkMain';

function sidebarLinks(win) {
  const sidebar = findFirst(win, (el) => text(el, 'AXSubrole') === 'AXLandmarkComplementary');
  return sidebar ? findAll(sidebar, (el) => role(el) === 'AXLink') : [];
}

function pageTitle(win) {
  const main = findFirst(win, isMain);
  const heading = main && findFirst(main, (el) => role(el) === 'AXHeading');
  return heading ? text(heading, 'AXTitle') : '';
}

const firstLine = (el) => text(el, 'AXTitle').split('\n')[0];

function pressAndWait(win, el, title) {
  perform(el, 'AXPress');
  if (!waitFor(() => pageTitle(win) === title, 5, 0.1)) fail(`Raycast Settings did not show the ${title} page`);
}

// Most extensions have a sidebar link, which can carry a badge: "AI Pro",
// "Widgets New". A few pages, such as Screen Awareness and AI Extensions, are
// reached from a button on the AI page.
function showExtension(win, title) {
  if (pageTitle(win) === title) return;
  const links = sidebarLinks(win);
  const link =
    links.find((l) => text(l, 'AXTitle') === title) ||
    links.find((l) => text(l, 'AXTitle').replace(/ (Pro|New)$/, '') === title);
  if (link) return pressAndWait(win, link, title);
  if (title !== 'AI') {
    showExtension(win, 'AI');
    const main = findFirst(win, isMain);
    const buttons = main ? findAll(main, (el) => role(el) === 'AXButton') : [];
    // "AI Extensions 32" carries a count.
    const button =
      buttons.find((el) => firstLine(el) === title) || buttons.find((el) => firstLine(el).startsWith(`${title} `));
    if (button) return pressAndWait(win, button, title);
  }
  return fail(`Raycast Settings has no page for the ${title} extension`);
}

// A command row is a button whose DOM id is the command name. Its title has
// more lines after the command title ("About <title>", alias and hotkey
// buttons), which tells it apart from plain buttons such as Window
// Management's "Create Command". When no row has the id, a row whose first
// title line is exactly the command title is used. Either match must be the
// only one on the page, so a similar command is never clicked by mistake.
function findRow(win, cmd) {
  const main = findFirst(win, isMain);
  if (!main) return null;
  const rows = findAll(main, (el) => role(el) === 'AXButton' && text(el, 'AXTitle').includes('\n'));
  const byId = rows.filter((row) => text(row, 'AXDOMIdentifier') === cmd.command);
  if (byId.length > 0) return byId.length === 1 ? byId[0] : null;
  const exact = rows.filter((row) => firstLine(row) === cmd.title);
  return exact.length === 1 ? exact[0] : null;
}

// Opens the command's page and finds its row. If the row does not show up,
// for example after an earlier run left the page half drawn, it opens another
// page and comes back once before giving up.
function showRow(win, cmd) {
  showExtension(win, cmd.extensionTitle);
  const row = waitFor(() => findRow(win, cmd), 3, 0.1);
  if (row) return row;
  showExtension(win, cmd.extensionTitle === 'AI' ? AI_EXTENSIONS : 'AI');
  showExtension(win, cmd.extensionTitle);
  return waitFor(() => findRow(win, cmd), 5, 0.1);
}

// Rows are one line tall. Some lists report a larger height that grows with
// each row, so only the top of the reported frame is trusted.
const ROW_HEIGHT = 46;
// The page header and its navigation buttons float over the top of the page.
const HEADER_HEIGHT = 70;

function scrollBy(rc, x, y, pixels) {
  requireFront(rc, SETTINGS);
  const hit = elementsAt(x, y)[0];
  if (pidOf(hit) !== rc.app.processIdentifier || text(element(hit, 'AXWindow'), 'AXTitle') !== SETTINGS) {
    fail('the Settings window is not under the pointer, so the run stopped without scrolling');
  }
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, $.CGPointMake(x, y), 0));
  delay(0.05);
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateScrollWheelEvent2(null, $.kCGScrollEventUnitPixel, 1, pixels, 0, 0));
  delay(0.4);
}

// Clicks the control at the right end of the command row: a checkbox on most
// pages, a "..." menu button on pages such as Window Management.
function clickRowControl(rc, win, row) {
  perform(row, 'AXScrollToVisible');
  perform(win, 'AXRaise');
  delay(0.3);
  const [left, top] = pair(win, 'AXPosition');
  const [, height] = pair(win, 'AXSize');
  const where = () => {
    const position = pair(row, 'AXPosition');
    const size = pair(row, 'AXSize');
    if (!position || !size) fail('cannot read where the command row is');
    return [position[0] + size[0] - 19, position[1] + Math.min(size[1], ROW_HEIGHT) / 2];
  };
  let target = where();
  // A row scrolled to the top edge sits under the page header.
  if (target[1] < top + HEADER_HEIGHT) {
    scrollBy(rc, target[0] - 100, top + height / 2, Math.round(top + height / 3 - target[1]));
    target = where();
  }
  if (target[1] < top + HEADER_HEIGHT || target[1] > top + height || target[0] < left) {
    fail('the command row is outside the visible part of the Settings window');
  }
  clickOn(rc, SETTINGS, target, (el) => sameElement(el, row), `the ${firstLine(row)} row`);
  delay(0.4);
}

const menuItem = (win, title) => findFirst(win, (el) => role(el) === 'AXMenuItem' && text(el, 'AXTitle') === title);

// Where the row control is a menu, it holds "Disable Command" or "Enable
// Command" depending on the current state. The item ignores AXPress, so it
// gets a real click too.
function pickFromRowMenu(rc, win, cmd) {
  const disable = () => menuItem(win, 'Disable Command');
  const enable = () => menuItem(win, 'Enable Command');
  if (!waitFor(() => disable() || enable(), 1, 0.1)) return;
  const item = cmd.enabled ? enable() : disable();
  if (!item) {
    const open = disable() || enable();
    const menu = open && element(open, 'AXParent');
    if (menu) perform(menu, 'AXCancel');
    if (waitFor(() => !(disable() || enable()), 0.5) === null && raycastInFront(rc)) pressKey(ESCAPE);
    fail(`the menu for ${cmd.title} has no "${cmd.enabled ? 'Enable' : 'Disable'} Command" item`);
  }
  const [x, y] = pair(item, 'AXPosition');
  const [, height] = pair(item, 'AXSize');
  const title = text(item, 'AXTitle');
  const isItem = (el) => role(el) === 'AXMenuItem' && text(el, 'AXTitle') === title;
  clickOn(rc, null, [x + 30, y + height / 2], isItem, `the "${title}" menu item`);
  delay(0.4);
}

const AI_EXTENSIONS = 'AI Extensions';
const isAiExtension = (cmd) => /^@/.test(cmd.subtitle || '');

// On the AI Extensions tab each extension is a group of buttons followed by
// its checkbox. The alias button's DOM id holds the extension and command
// keys: "c:r:<extension>::-::<command>", with ":" written as "_3A".
function aiExtensionCheckbox(rc, cmd) {
  const win = openSettings(rc);
  showExtension(win, AI_EXTENSIONS);
  const id = `settings-command-c:r:${cmd.extension}::-::${cmd.command}-alias`.replace(/:/g, '_3A');
  const holdsAlias = (el) => children(el).some((child) => text(child, 'AXDOMIdentifier') === id);
  const find = () => {
    const main = findFirst(win, isMain);
    const alias = main && findFirst(main, (el) => text(el, 'AXDOMIdentifier') === id);
    const group = alias && element(alias, 'AXParent');
    const list = group && element(group, 'AXParent');
    if (!list) return null;
    const siblings = children(list);
    const at = siblings.findIndex(holdsAlias);
    return at < 0 ? null : siblings.slice(at + 1).find((el) => role(el) === 'AXCheckBox') || null;
  };
  return waitFor(find, 3, 0.1) || fail(`cannot find ${cmd.title} on the AI Extensions tab of Raycast Settings`);
}

const checked = (box) => Number(attr(box, 'AXValue')) === 1;

function setAiExtension(rc, cmd) {
  const box = aiExtensionCheckbox(rc, cmd);
  const current = checked(box);
  if (current === cmd.enabled) return { changed: false, enabled: current };
  perform(box, 'AXPress');
  waitFor(() => checked(aiExtensionCheckbox(rc, cmd)) === cmd.enabled, 3, 0.1);
  const now = checked(aiExtensionCheckbox(rc, cmd));
  return { changed: now !== current, enabled: now };
}

function readEnabled(rc, cmd) {
  return isAiExtension(cmd) ? checked(aiExtensionCheckbox(rc, cmd)) : isEnabled(rc, cmd);
}

function setEnabled(rc, cmd) {
  if (isAiExtension(cmd)) return setAiExtension(rc, cmd);
  const current = typeof cmd.current === 'boolean' ? cmd.current : isEnabled(rc, cmd);
  if (current === cmd.enabled) return { changed: false, enabled: current };
  closeLauncher(rc);
  const win = openSettings(rc);
  const row = showRow(win, cmd);
  if (!row) fail(`cannot find ${cmd.title} on the ${cmd.extensionTitle} page of Raycast Settings`);
  clickRowControl(rc, win, row);
  pickFromRowMenu(rc, win, cmd);
  // Root search can take a moment to reflect the change.
  let now = current;
  waitFor(() => {
    now = isEnabled(rc, cmd);
    return now === cmd.enabled;
  }, 3, 0.2);
  return { changed: now !== current, enabled: now };
}

// Brings Raycast, with its Settings window, to the front and reports whether
// it got there.
function bringToFront(rc, win) {
  rc.app.activateWithOptions($.NSApplicationActivateIgnoringOtherApps);
  if (win) perform(win, 'AXRaise');
  return Boolean(waitFor(() => raycastInFront(rc), 3, 0.1));
}

function check(rc) {
  const win = openSettings(rc, { activate: true });
  if (!bringToFront(rc, win)) return { ok: false, message: 'Raycast Settings did not come to the front' };
  const links = waitFor(() => {
    const found = sidebarLinks(win);
    return found.length > 0 ? found : null;
  }, 5, 0.1);
  if (!links) return { ok: false, message: 'Raycast Settings opened, but its extension list did not show up' };
  return { ok: true, message: `Raycast Settings is open (${links.length} pages)` };
}

function close(rc) {
  closeLauncher(rc);
  const win = windowTitled(rc, SETTINGS);
  const button = win && findFirst(win, (el) => text(el, 'AXSubrole') === 'AXCloseButton');
  if (button) perform(button, 'AXPress');
  return {};
}

function dispatch(action, input) {
  if (action === 'permission') return { trusted: Boolean($.AXIsProcessTrusted()), running: raycast() !== null };
  const rc = requireRaycast();
  if (action === 'check') return check(rc);
  if (action === 'is-enabled' || action === 'set-enabled') {
    // A run starts with check, which brings Raycast to the front. If it is
    // not in front now, another app came to the front since. Only a retried
    // read, which changes nothing, brings Raycast back first.
    if (action === 'is-enabled' && input.retry) {
      closeLauncher(rc);
      if (!bringToFront(rc, windowTitled(rc, SETTINGS))) fail(FOCUS_LOST);
    }
    requireFront(rc);
    return action === 'is-enabled' ? { enabled: readEnabled(rc, input) } : setEnabled(rc, input);
  }
  if (action === 'close') return close(rc);
  return fail(`unknown action ${action}`);
}

// Called by osascript with the command line arguments.
function run(argv) {
  try {
    const input = argv[1] ? JSON.parse(argv[1]) : {};
    return JSON.stringify({ ok: true, result: dispatch(argv[0], input) });
  } catch (error) {
    return JSON.stringify({ ok: false, error: String(error.message || error) });
  }
}
