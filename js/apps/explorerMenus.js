import {
    HOME_PATH,
    getNode,
    isFolderNode,
    isUrlFile,
    parseUrlFileContent
} from '../filesystem.js';
import { isHiddenExplorerItem } from './explorerPresentation.js';
import { openFileNode } from '../launcher.js';
import { showAboutInternetExplorer, showShellAbout } from '../os/DialogManager.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';

function getGoToMenuItems(explorer) {
    return [
        { label: "Back", disabled: () => explorer.historyIndex <= 0, onClick: () => explorer.goBack() },
        { label: "Forward", disabled: () => explorer.historyIndex >= explorer.history.length - 1, onClick: () => explorer.goForward() },
        { label: "Up One Level", disabled: () => explorer.mode !== "folder", onClick: () => explorer.goUp() },
        { type: "divider" },
        {
            label: "Home Page",
            onClick: () => {
                playSound(SOUNDS.START_NAVIGATION);
                explorer.renderWeb();
            }
        }
    ];
}

function getFileMenuItems(explorer) {
    if (explorer.mode === "web") {
        return [
            { label: "New", hasSubmenu: true, disabled: true },
            { label: "Open...", shortcut: "Ctrl+O", disabled: true },
            { label: "Edit", disabled: true },
            { label: "Save", shortcut: "Ctrl+S", disabled: true },
            { label: "Save As...", disabled: true },
            { type: "divider" },
            { label: "Page Setup...", disabled: true },
            { label: "Print...", shortcut: "Ctrl+P", disabled: true },
            { label: "Print Preview...", disabled: true },
            { type: "divider" },
            { label: "Send", hasSubmenu: true, disabled: true },
            { label: "Import and Export...", disabled: true },
            { type: "divider" },
            { label: "Properties", disabled: true },
            { label: "Work Offline", disabled: true },
            { label: "Close", onClick: () => explorer.close() }
        ];
    }
    return [
        { label: "New", hasSubmenu: true, disabled: true },
        { type: "divider" },
        { label: "Create Shortcut", disabled: true },
        { label: "Delete", disabled: true },
        { label: "Rename", disabled: true },
        { label: "Properties", disabled: true },
        { type: "divider" },
        { label: "Work Offline", disabled: true },
        { label: "Close", onClick: () => explorer.close() }
    ];
}

function getEditMenuItems(explorer) {
    if (explorer.mode === "web") {
        return [
            { label: "Cut", shortcut: "Ctrl+X", disabled: true },
            { label: "Copy", shortcut: "Ctrl+C", disabled: true },
            { label: "Paste", shortcut: "Ctrl+V", disabled: true },
            { type: "divider" },
            { label: "Select All", shortcut: "Ctrl+A", disabled: true },
            { type: "divider" },
            { label: "Find (on This Page)...", shortcut: "Ctrl+F", disabled: true }
        ];
    }
    return [
        { label: "Undo", shortcut: "Ctrl+Z", disabled: true },
        { type: "divider" },
        { label: "Cut", shortcut: "Ctrl+X", disabled: true },
        { label: "Copy", shortcut: "Ctrl+C", disabled: true },
        { label: "Paste", shortcut: "Ctrl+V", disabled: true },
        { label: "Paste Shortcut", disabled: true },
        { type: "divider" },
        { label: "Select All", shortcut: "Ctrl+A", disabled: true },
        { label: "Invert Selection", disabled: true }
    ];
}

function getViewMenuItems(explorer) {
    const goToItem = { label: "Go To", submenu: getGoToMenuItems(explorer) };
    const statusBarItem = {
        label: "Status Bar",
        checked: () => explorer.isStatusBarVisible(),
        onClick: () => explorer.toggleStatusBar()
    };

    if (explorer.mode === "web") {
        return [
            { label: "Toolbars", hasSubmenu: true, disabled: true },
            statusBarItem,
            { label: "Explorer Bar", hasSubmenu: true, disabled: true },
            { type: "divider" },
            goToItem,
            { label: "Stop", shortcut: "Esc", onClick: () => explorer.stopWeb() },
            { label: "Refresh", shortcut: "F5", onClick: () => explorer.refreshWeb() },
            { type: "divider" },
            { label: "Text Size", hasSubmenu: true, disabled: true },
            { label: "Encoding", hasSubmenu: true, disabled: true },
            { type: "divider" },
            { label: "Source", disabled: true },
            { label: "Privacy Report...", disabled: true },
            { label: "Full Screen", shortcut: "F11", disabled: true }
        ];
    }
    return [
        { label: "Toolbars", hasSubmenu: true, disabled: true },
        statusBarItem,
        { label: "Explorer Bar", hasSubmenu: true, disabled: true },
        { type: "divider" },
        { label: "Thumbnails", disabled: true },
        { label: "Tiles", disabled: true },
        { label: "Icons", disabled: true },
        { label: "List", disabled: true },
        { label: "Details", disabled: true },
        { type: "divider" },
        { label: "Arrange Icons by", hasSubmenu: true, disabled: true },
        { type: "divider" },
        { label: "Choose Details...", disabled: true },
        goToItem,
        { label: "Refresh", onClick: () => explorer.refreshCurrentView() }
    ];
}

function buildFavoritesItems(explorer, folderPath = [...HOME_PATH, "Favorites"]) {
    const folderNode = getNode(folderPath);
    if (!isFolderNode(folderNode)) return [];

    const entries = Object.entries(folderNode)
        .filter(([name, value]) => !isHiddenExplorerItem(folderPath, name, value))
        .sort(([nameA, nodeA], [nameB, nodeB]) => {
            const aIsFolder = isFolderNode(nodeA);
            const bIsFolder = isFolderNode(nodeB);
            if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;
            return nameA.localeCompare(nameB, undefined, { sensitivity: "base" });
        });

    return entries.map(([name, value]) => {
        const entryPath = [...folderPath, name];
        if (isFolderNode(value)) {
            return {
                label: name,
                submenu: buildFavoritesItems(explorer, entryPath)
            };
        }
        if (isUrlFile(name)) {
            const url = parseUrlFileContent(value.content);
            return {
                label: name.replace(/\.url$/i, ""),
                disabled: !url,
                onClick: () => explorer.openWebUrl(url)
            };
        }
        return {
            label: name,
            onClick: () => openFileNode(entryPath, value, { autoplay: true })
        };
    });
}

function getFavoritesMenuItems(explorer) {
    const favoriteItems = buildFavoritesItems(explorer);
    return [
        { label: "Add to Favorites...", disabled: true },
        { label: "Organize Favorites...", disabled: true },
        ...(favoriteItems.length > 0 ? [{ type: "divider" }, ...favoriteItems] : [])
    ];
}

function getToolsMenuItems(explorer) {
    if (explorer.mode === "web") {
        return [
            { label: "Mail and News", hasSubmenu: true, disabled: true },
            { label: "Pop-up Blocker", hasSubmenu: true, disabled: true },
            { label: "Manage Add-ons...", disabled: true },
            { label: "Synchronize...", disabled: true },
            { label: "Windows Update", disabled: true },
            { type: "divider" },
            { label: "Windows Messenger", disabled: true },
            { label: "Diagnose Connection Problems...", disabled: true },
            { type: "divider" },
            { label: "Internet Options...", disabled: true }
        ];
    }
    return [
        { label: "Map Network Drive...", disabled: true },
        { label: "Disconnect Network Drive...", disabled: true },
        { label: "Synchronize...", disabled: true },
        { type: "divider" },
        { label: "Folder Options...", disabled: true }
    ];
}

function getHelpMenuItems(explorer) {
    if (explorer.mode === "web") {
        return [
            { label: "Contents and Index", disabled: true },
            { label: "Tip of the Day", disabled: true },
            { label: "For Netscape Users", disabled: true },
            { label: "Online Support", disabled: true },
            { label: "Send Feedback", disabled: true },
            { type: "divider" },
            { label: "About Internet Explorer", onClick: () => showAboutInternetExplorer(explorer.id) }
        ];
    }
    return [
        { label: "Help and Support Center", disabled: true },
        { type: "divider" },
        { label: "Is this copy of Windows legal?", disabled: true },
        { label: "About Windows", onClick: () => showShellAbout("windows", explorer.id) }
    ];
}

export function getExplorerMenus(explorer) {
    return [
        { label: "File", items: () => getFileMenuItems(explorer) },
        { label: "Edit", items: () => getEditMenuItems(explorer) },
        { label: "View", items: () => getViewMenuItems(explorer) },
        { label: "Favorites", items: () => getFavoritesMenuItems(explorer) },
        { label: "Tools", items: () => getToolsMenuItems(explorer) },
        { label: "Help", items: () => getHelpMenuItems(explorer) }
    ];
}
