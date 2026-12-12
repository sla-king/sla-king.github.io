import {
    HOME_PATH,
    getNode,
    getPathString,
    isExecutableFile,
    isFileNode,
    isFolderNode,
    isUrlFile,
    parseUrlFileContent,
    resolvePath
} from '../filesystem.js';
import {
    HOME_PAGE_SRC,
    HOME_URL,
    resolveWebTarget
} from '../webRoutes.js';
import {
    MY_DOCUMENTS_TOOLTIP,
    SHARED_DOCUMENTS_TOOLTIP,
    getDriveTooltip,
    getFolderIcon,
    getItemTooltip,
    getNodeIcon,
    isHiddenExplorerItem,
    truncateTooltipLines
} from './explorerPresentation.js';

export const DEFAULT_FOLDER_PATH = [...HOME_PATH, "My Documents"];
const SHARED_DOCS_PATH = ["C:", "Documents and Settings", "All Users", "Documents"];
const DESKTOP_PATH = [...HOME_PATH, "Desktop"];
const FAVORITES_PATH = [...HOME_PATH, "Favorites"];

const COMPUTER_SECTIONS = [
    {
        heading: "Files Stored on This Computer",
        items: [
            {
                label: "Shared Documents",
                icon: "assets/shell/folder.png",
                tooltip: truncateTooltipLines(SHARED_DOCUMENTS_TOOLTIP),
                path: SHARED_DOCS_PATH,
                scope: "computer"
            },
            {
                label: "sla-king's Documents",
                icon: "assets/shell/folder.png",
                tooltip: truncateTooltipLines(MY_DOCUMENTS_TOOLTIP),
                path: DEFAULT_FOLDER_PATH,
                scope: "computer"
            }
        ]
    },
    {
        heading: "Hard Disk Drives",
        items: [
            {
                label: "Local Disk (C:)",
                icon: "assets/shell/drive_local.png",
                tooltip: truncateTooltipLines(getDriveTooltip("C:")),
                path: ["C:"],
                scope: "disk"
            }
        ]
    }
];
const COMPUTER_OBJECT_COUNT = COMPUTER_SECTIONS.reduce((sum, section) => sum + section.items.length, 0);

const SCOPE_PARENTS = {
    desktop: {
        roots: [DEFAULT_FOLDER_PATH],
        openParent: (session) => session.openDesktop({ notify: true })
    },
    computer: {
        roots: [DEFAULT_FOLDER_PATH, SHARED_DOCS_PATH],
        openParent: (session) => session.openComputer({ notify: true })
    }
};

function isSameEntry(a, b) {
    if (!a || !b || a.mode !== b.mode) return false;
    if (a.mode === "computer" || a.mode === "desktop") return true;
    if (a.mode === "web") return a.url === b.url && Boolean(a.isError) === Boolean(b.isError);
    return getPathString(a.path).toLowerCase() === getPathString(b.path).toLowerCase() &&
        (a.scope || "disk") === (b.scope || "disk");
}

function getEntryLabel(entry) {
    if (!entry) return "";
    if (entry.mode === "computer") return "My Computer";
    if (entry.mode === "desktop") return "Desktop";
    if (entry.mode === "web") return entry.isError ? "Cannot find server" : entry.url;
    if (entry.path.length === 1) return `Local Disk (${entry.path[0]})`;
    return entry.path[entry.path.length - 1] || "Explorer";
}

function getEntryTitle(entry) {
    if (!entry) return "";
    if (entry.mode === "computer") return "My Computer";
    if (entry.mode === "desktop") return "Desktop";
    if (entry.mode === "web") return entry.url;
    return formatFolderAddress(entry.path, entry.scope);
}

function isSamePath(a, b) {
    return getPathString(a).toLowerCase() === getPathString(b).toLowerCase();
}

function formatFolderAddress(path, scope = "disk") {
    if (scope === "desktop" && isSamePath(path, DEFAULT_FOLDER_PATH)) {
        return "My Documents";
    }
    return getPathString(path);
}

export function isUnderPath(path, rootPath) {
    return path.length >= rootPath.length &&
        rootPath.every((part, i) => path[i]?.toLowerCase() === part.toLowerCase());
}

function resolveMyDocumentsShortcut(rawInput) {
    const clean = (rawInput || "").replace(/"/g, "").trim();
    const match = clean.match(/^my documents(?:[/\\]+(.*))?$/i);
    if (!match) return null;
    const sub = match[1] || "";
    return sub ? resolvePath(sub, DEFAULT_FOLDER_PATH) : [...DEFAULT_FOLDER_PATH];
}

function compareExplorerEntries([nameA, nodeA], [nameB, nodeB]) {
    const aIsFolder = isFolderNode(nodeA);
    const bIsFolder = isFolderNode(nodeB);
    if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;
    return nameA.localeCompare(nameB, undefined, { sensitivity: "base" });
}

function buildFavoritesTree(folderPath = FAVORITES_PATH) {
    const folderNode = getNode(folderPath);
    if (!isFolderNode(folderNode)) return [];

    const entries = Object.entries(folderNode)
        .filter(([name, value]) => !isHiddenExplorerItem(folderPath, name, value))
        .sort(compareExplorerEntries);

    return entries.map(([name, value]) => {
        const entryPath = [...folderPath, name];
        if (isFolderNode(value)) {
            return {
                kind: "folder",
                label: name,
                icon: "assets/shell/folder_16.png",
                children: buildFavoritesTree(entryPath)
            };
        }
        if (isUrlFile(name)) {
            return {
                kind: "url",
                label: name.replace(/\.url$/i, ""),
                icon: "assets/shell/file_url_16.png",
                url: parseUrlFileContent(value.content)
            };
        }
        return {
            kind: "file",
            label: name,
            icon: "assets/shell/file_text_16.png",
            path: entryPath,
            node: value
        };
    });
}

function buildFolderBranch(folderPath, idPrefix = "path", scope = "disk") {
    const folderNode = getNode(folderPath);
    if (!isFolderNode(folderNode)) return [];

    return Object.entries(folderNode)
        .filter(([, value]) => isFolderNode(value))
        .sort(([nameA], [nameB]) => nameA.localeCompare(nameB, undefined, { sensitivity: "base" }))
        .map(([name]) => {
            const childPath = [...folderPath, name];
            return {
                id: `${idPrefix}:${getPathString(childPath).toLowerCase()}`,
                kind: "folder",
                scope,
                label: name,
                icon: getFolderIcon(childPath, true, scope),
                path: childPath,
                children: buildFolderBranch(childPath, idPrefix, scope)
            };
        });
}

function createFolderRootNode(id, label, path, { scope = "disk" } = {}) {
    return {
        id,
        kind: "folder",
        scope,
        label,
        icon: getFolderIcon(path, true, scope),
        path,
        children: buildFolderBranch(path, id, scope)
    };
}

// Headless navigation, history, address resolution, and snapshot model for Explorer
export class ExplorerSession {
    constructor() {
        this.mode = "folder";
        this.folderScope = "disk";
        this.webUrl = HOME_URL;
        this.webFrameSrc = HOME_PAGE_SRC;
        this.isWebError = false;
        this.path = [...DEFAULT_FOLDER_PATH];
        this.history = [];
        this.historyIndex = -1;
    }

    pushHistory(entry) {
        if (isSameEntry(this.history[this.historyIndex], entry)) return;
        this.history = this.history.slice(0, this.historyIndex + 1);
        this.history.push(entry);
        this.historyIndex = this.history.length - 1;
    }

    buildFolderItems(targetPath = this.path) {
        const node = getNode(targetPath);
        if (!isFolderNode(node)) return { items: [], bytes: 0 };

        const items = [];
        let bytes = 0;

        const entries = Object.entries(node)
            .filter(([key, value]) => !isHiddenExplorerItem(targetPath, key, value))
            .sort(compareExplorerEntries);

        for (const [key, value] of entries) {
            if (isFileNode(value)) {
                bytes += value.size;
            }
            const itemPath = [...targetPath, key];
            const isFolder = isFolderNode(value);
            const label = !isFolder && isExecutableFile(key) ? key.replace(/\.exe$/i, "") : key;
            items.push({
                label,
                icon: getNodeIcon(itemPath, key, value),
                tooltip: truncateTooltipLines(getItemTooltip(itemPath, key, value)),
                kind: isFolder ? "folder" : "file",
                path: itemPath,
                node: value
            });
        }

        return { items, bytes };
    }

    buildDesktopItems() {
        const systemItems = [
            {
                label: "My Documents",
                icon: "assets/shell/folder_documents.png",
                tooltip: truncateTooltipLines(MY_DOCUMENTS_TOOLTIP),
                kind: "folder",
                path: DEFAULT_FOLDER_PATH,
                scope: "desktop"
            },
            {
                label: "My Computer",
                icon: "assets/shell/my_computer.png",
                tooltip: "Shows the disk drives and hardware connected to this computer.",
                kind: "computer"
            }
        ];
        const { items } = this.buildFolderItems(DESKTOP_PATH);
        return [...systemItems, ...items];
    }

    getSnapshot() {
        const isWeb = this.mode === "web";
        const canGoBack = this.historyIndex > 0;
        const canGoForward = this.historyIndex < this.history.length - 1;
        const nav = {
            isWeb,
            canGoBack,
            backLabel: canGoBack ? `Back to ${getEntryLabel(this.history[this.historyIndex - 1])}` : "Back",
            canGoForward,
            forwardLabel: canGoForward ? `Forward to ${getEntryLabel(this.history[this.historyIndex + 1])}` : "Forward",
            canGoUp: this.mode === "folder" || this.mode === "computer"
        };

        if (isWeb) {
            return {
                mode: "web",
                title: this.isWebError
                    ? "Cannot find server - Microsoft Internet Explorer"
                    : `${this.webUrl} - Microsoft Internet Explorer`,
                windowIcon: "assets/shell/file_url_16.png",
                addressValue: this.webUrl,
                addressIcon: "assets/shell/file_url_16.png",
                web: {
                    url: this.webUrl,
                    frameSrc: this.webFrameSrc,
                    isError: this.isWebError
                },
                nav,
                statusBar: {
                    isWeb: true,
                    showBytes: false,
                    text: this.isWebError ? "The page cannot be displayed" : "Done",
                    icon: "assets/shell/file_url_16.png",
                    bytesText: "",
                    infoText: "Internet",
                    infoIcon: "assets/explorer/web_status.png"
                }
            };
        }

        if (this.mode === "desktop") {
            const folderItems = this.buildDesktopItems();
            return {
                mode: "desktop",
                title: "Desktop",
                windowIcon: "assets/shell/desktop_16.png",
                addressValue: "Desktop",
                addressIcon: "assets/shell/desktop_16.png",
                folderItems,
                nav,
                statusBar: {
                    isWeb: false,
                    showBytes: false,
                    text: `${folderItems.length} object${folderItems.length === 1 ? "" : "s"}`,
                    icon: "",
                    bytesText: "",
                    infoText: "",
                    infoIcon: ""
                }
            };
        }

        if (this.mode === "computer") {
            return {
                mode: "computer",
                title: "My Computer",
                windowIcon: "assets/shell/my_computer_16.png",
                addressValue: "My Computer",
                addressIcon: "assets/shell/my_computer_16.png",
                computerSections: COMPUTER_SECTIONS,
                nav,
                statusBar: {
                    isWeb: false,
                    text: `${COMPUTER_OBJECT_COUNT} object${COMPUTER_OBJECT_COUNT === 1 ? "" : "s"}`,
                    icon: "",
                    bytesText: "",
                    infoText: "My Computer",
                    infoIcon: "assets/shell/my_computer_16.png"
                }
            };
        }

        const folderIcon = getFolderIcon(this.path, true, this.folderScope);
        const { items: folderItems, bytes } = this.buildFolderItems();
        const folderTitle = this.path.length === 1
            ? `Local Disk (${this.path[0]})`
            : (this.path[this.path.length - 1] || "Explorer");

        return {
            mode: "folder",
            folderScope: this.folderScope,
            path: [...this.path],
            title: folderTitle,
            windowIcon: folderIcon,
            addressValue: formatFolderAddress(this.path, this.folderScope),
            addressIcon: folderIcon,
            folderItems,
            nav,
            statusBar: {
                isWeb: false,
                text: `${folderItems.length} object${folderItems.length === 1 ? "" : "s"}`,
                icon: "",
                bytesText: `${bytes.toLocaleString("en-US")} bytes`,
                infoText: "My Computer",
                infoIcon: "assets/shell/my_computer_16.png"
            }
        };
    }

    getAddressValue() {
        if (this.mode === "web") return this.webUrl;
        if (this.mode === "computer") return "My Computer";
        if (this.mode === "desktop") return "Desktop";
        return formatFolderAddress(this.path, this.folderScope);
    }

    result({ changed = true, sound = null, effect = null } = {}) {
        return {
            changed,
            sound,
            effect,
            snapshot: changed ? this.getSnapshot() : null
        };
    }

    openWeb({ url = HOME_URL, frameSrc = null, isError = false, recordHistory = true, notify = false } = {}) {
        const target = resolveWebTarget(url);
        const resolvedUrl = target ? target.url : url;
        const resolvedSrc = frameSrc || target?.frameSrc || resolvedUrl;

        this.mode = "web";
        this.webUrl = resolvedUrl;
        this.webFrameSrc = resolvedSrc;
        this.isWebError = isError;

        if (recordHistory) {
            this.pushHistory({ mode: "web", url: resolvedUrl, frameSrc: resolvedSrc, isError });
        }

        const sound = isError ? "error" : (notify ? "navigate" : null);
        return this.result({ changed: true, sound });
    }

    openComputer({ recordHistory = true, notify = false } = {}) {
        this.mode = "computer";
        this.folderScope = "disk";
        this.isWebError = false;
        if (recordHistory) {
            this.pushHistory({ mode: "computer" });
        }
        return this.result({ changed: true, sound: notify ? "navigate" : null });
    }

    openDesktop({ recordHistory = true, notify = false } = {}) {
        this.mode = "desktop";
        this.folderScope = "desktop";
        this.isWebError = false;
        if (recordHistory) {
            this.pushHistory({ mode: "desktop" });
        }
        return this.result({ changed: true, sound: notify ? "navigate" : null });
    }

    openFolder(path = DEFAULT_FOLDER_PATH, { recordHistory = true, notify = false, scope = "disk" } = {}) {
        const node = getNode(path);
        if (!isFolderNode(node)) {
            return this.result({ changed: false });
        }
        this.mode = "folder";
        this.folderScope = scope;
        this.isWebError = false;
        this.path = [...path];
        if (recordHistory) {
            this.pushHistory({ mode: "folder", path: [...path], scope });
        }
        return this.result({ changed: true, sound: notify ? "navigate" : null });
    }

    applyHistoryEntry(entry) {
        if (!entry) return this.result({ changed: false });
        if (entry.mode === "computer") {
            return this.openComputer({ recordHistory: false, notify: true });
        }
        if (entry.mode === "desktop") {
            return this.openDesktop({ recordHistory: false, notify: true });
        }
        if (entry.mode === "web") {
            return this.openWeb({
                url: entry.url,
                frameSrc: entry.frameSrc,
                isError: Boolean(entry.isError),
                recordHistory: false,
                notify: !entry.isError
            });
        }
        return this.openFolder([...entry.path], {
            recordHistory: false,
            notify: true,
            scope: entry.scope || "disk"
        });
    }

    goBack() {
        if (this.historyIndex <= 0) return this.result({ changed: false });
        return this.applyHistoryEntry(this.history[--this.historyIndex]);
    }

    goForward() {
        if (this.historyIndex >= this.history.length - 1) return this.result({ changed: false });
        return this.applyHistoryEntry(this.history[++this.historyIndex]);
    }

    jumpToHistory(index) {
        if (index < 0 || index >= this.history.length) {
            return this.result({ changed: false });
        }
        this.historyIndex = index;
        return this.applyHistoryEntry(this.history[index]);
    }

    goUp() {
        if (this.mode === "computer") {
            return this.openDesktop({ notify: true });
        }
        if (this.mode !== "folder") return this.result({ changed: false });

        const scoped = SCOPE_PARENTS[this.folderScope];
        if (scoped) {
            if (scoped.roots.some((root) => isSamePath(this.path, root))) {
                return scoped.openParent(this);
            }
            if (scoped.roots.some((root) => isUnderPath(this.path, root))) {
                return this.openFolder(this.path.slice(0, -1), { notify: true, scope: this.folderScope });
            }
        }

        if (this.path.length > 1) {
            return this.openFolder(this.path.slice(0, -1), { notify: true, scope: "disk" });
        }
        if (this.path.length === 1) {
            return this.openComputer({ notify: true });
        }
        return this.result({ changed: false });
    }

    goHome() {
        return this.openWeb({ url: HOME_URL, isError: false, notify: true });
    }

    stopWeb() {
        if (this.mode !== "web") return this.result({ changed: false });
        return this.result({ changed: false, effect: { type: "stop-web" } });
    }

    refresh() {
        if (this.mode === "web") {
            if (this.isWebError) {
                return this.openWeb({ url: this.webUrl, isError: true, recordHistory: false });
            }
            return this.result({ changed: false, effect: { type: "reload-frame" } });
        }
        if (this.mode === "computer") {
            return this.openComputer({ recordHistory: false });
        }
        if (this.mode === "desktop") {
            return this.openDesktop({ recordHistory: false });
        }
        return this.openFolder([...this.path], { recordHistory: false, scope: this.folderScope });
    }

    openWebUrl(rawUrl) {
        const webTarget = resolveWebTarget(rawUrl);
        if (webTarget) {
            if (this.mode === "web" && !this.isWebError && this.webUrl === webTarget.url) {
                return this.result({
                    changed: false,
                    sound: "navigate",
                    effect: { type: "reload-frame" }
                });
            }
            return this.openWeb({ url: webTarget.url, frameSrc: webTarget.frameSrc, notify: true });
        }
        if (/^https?:\/\//i.test(rawUrl)) {
            return this.openWeb({ url: rawUrl, isError: true });
        }
        return null;
    }

    navigateFromAddress(rawInput) {
        const rawValue = (rawInput || "").trim();
        if (!rawValue) {
            if (this.mode !== "web") {
                return this.result({
                    changed: false,
                    effect: { type: "address-error", target: "" }
                });
            }
            return this.result({ changed: false });
        }

        if (rawValue.toLowerCase() === "my computer") {
            return this.openComputer({ notify: true });
        }
        if (rawValue.toLowerCase() === "desktop") {
            return this.openDesktop({ notify: true });
        }

        if (resolveWebTarget(rawValue)) {
            return this.openWebUrl(rawValue);
        }

        const myDocsPath = resolveMyDocumentsShortcut(rawValue);
        const candidatePath = myDocsPath || resolvePath(rawValue, this.path);
        const targetNode = getNode(candidatePath);

        if (!targetNode) {
            if (this.mode === "web" || /^https?:\/\//i.test(rawValue)) {
                return this.openWeb({ url: rawValue, isError: true });
            }
            return this.result({
                changed: false,
                effect: { type: "address-error", target: rawValue }
            });
        }

        if (isFileNode(targetNode)) {
            return this.result({
                changed: false,
                effect: { type: "open-file", path: candidatePath, node: targetNode }
            });
        }

        return this.openFolder(candidatePath, {
            notify: true,
            scope: myDocsPath && isUnderPath(candidatePath, DEFAULT_FOLDER_PATH) ? "desktop" : "disk"
        });
    }

    getHistoryItems(direction) {
        const isBack = direction === "back";
        const start = isBack ? this.historyIndex - 1 : this.historyIndex + 1;
        const step = isBack ? -1 : 1;
        const items = [];

        for (let i = start; i >= 0 && i < this.history.length; i += step) {
            const entry = this.history[i];
            items.push({ index: i, label: getEntryLabel(entry), title: getEntryTitle(entry) });
        }
        return items;
    }

    getAutoCompleteMatches(rawInput) {
        if (!rawInput || this.mode !== "folder") return [];

        const lastSlashIdx = Math.max(rawInput.lastIndexOf("/"), rawInput.lastIndexOf("\\"));
        if (lastSlashIdx === -1 && rawInput.toLowerCase() === "c:") {
            return ["C:\\"];
        }

        const dirPart = lastSlashIdx !== -1 ? rawInput.slice(0, lastSlashIdx + 1) : "";
        const prefix = lastSlashIdx !== -1 ? rawInput.slice(lastSlashIdx + 1) : rawInput;
        if (prefix === "." || prefix === "..") return [];

        const targetDirPath = dirPart
            ? (resolveMyDocumentsShortcut(dirPart) || resolvePath(dirPart.replace(/"/g, ""), this.path))
            : this.path;
        const dirNode = getNode(targetDirPath);
        if (!isFolderNode(dirNode)) return [];

        const lowerPrefix = prefix.replace(/"/g, "").toLowerCase();
        return Object.keys(dirNode)
            .filter((key) => !isHiddenExplorerItem(targetDirPath, key, dirNode[key]) &&
                key.toLowerCase().startsWith(lowerPrefix))
            .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
            .map((key) => `${dirPart}${key}`);
    }

    getFavorites() {
        return buildFavoritesTree();
    }

    getFoldersTree() {
        return [{
            id: "desktop",
            kind: "desktop",
            label: "Desktop",
            icon: "assets/shell/desktop_16.png",
            children: [
                createFolderRootNode("root:my-documents", "My Documents", DEFAULT_FOLDER_PATH, { scope: "desktop" }),
                {
                    id: "computer",
                    kind: "computer",
                    label: "My Computer",
                    icon: "assets/shell/my_computer_16.png",
                    children: [
                        createFolderRootNode("path:c:", "Local Disk (C:)", ["C:"], { scope: "disk" }),
                        createFolderRootNode("shortcut:shared-documents", "Shared Documents", SHARED_DOCS_PATH, { scope: "computer" }),
                        createFolderRootNode("shortcut:my-documents", "sla-king's Documents", DEFAULT_FOLDER_PATH, { scope: "computer" })
                    ]
                }
            ]
        }];
    }

    match(input = {}) {
        if (input.mode === "web") {
            if (this.mode !== "web") return 0;
            // Prefer the matching URL; otherwise reuse any live web window
            return this.webUrl === input.url && !this.isWebError ? 2 : 1;
        }
        if (input.mode === "computer") {
            return this.mode === "computer" ? 1 : 0;
        }
        if (input.mode === "desktop") {
            return this.mode === "desktop" ? 1 : 0;
        }
        if (this.mode !== "folder") return 0;
        const path = input.path || DEFAULT_FOLDER_PATH;
        return isSamePath(this.path, path) ? 1 : 0;
    }

    activate(input = {}, { isNew = false } = {}) {
        if (input.mode === "web") {
            let results = [];
            if (isNew) {
                // Seed history with Home so Back works after a direct launch
                results.push(this.openWeb({ url: HOME_URL, isError: false }));
                if (input.url === HOME_URL && !input.isError) return results;
            } else if (
                this.webUrl === input.url &&
                Boolean(this.isWebError) === Boolean(input.isError)
            ) {
                return results;
            }
            results.push(this.openWeb({
                url: input.url,
                frameSrc: input.frameSrc,
                isError: input.isError,
                recordHistory: true
            }));
            return results;
        }
        if (!isNew) return [];
        if (input.mode === "computer") {
            return [this.openComputer()];
        }
        if (input.mode === "desktop") {
            return [this.openDesktop()];
        }
        return [this.openFolder(input.path || DEFAULT_FOLDER_PATH, { scope: input.scope || "disk" })];
    }
}
