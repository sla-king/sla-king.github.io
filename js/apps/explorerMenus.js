function getGoToMenuItems(ctx) {
    return [
        { label: "Back", disabled: () => !ctx.getSnapshot().nav.canGoBack, onClick: ctx.onGoBack },
        { label: "Forward", disabled: () => !ctx.getSnapshot().nav.canGoForward, onClick: ctx.onGoForward },
        { label: "Up One Level", disabled: () => !ctx.getSnapshot().nav.canGoUp, onClick: ctx.onGoUp },
        { type: "divider" },
        { label: "Home Page", onClick: ctx.onHome }
    ];
}

function getFileMenuItems(ctx) {
    if (ctx.getSnapshot().mode === "web") {
        return [
            {
                label: "New",
                submenu: [
                    { label: "Window", shortcut: "Ctrl+N", onClick: ctx.onNewWindow }
                ]
            },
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
            { label: "Close", onClick: ctx.onClose }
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
        { label: "Close", onClick: ctx.onClose }
    ];
}

function getEditMenuItems(ctx) {
    if (ctx.getSnapshot().mode === "web") {
        return [
            { label: "Cut", shortcut: "Ctrl+X", disabled: () => !ctx.canCut(), onClick: () => ctx.onCut() },
            { label: "Copy", shortcut: "Ctrl+C", disabled: () => !ctx.canCopy(), onClick: () => ctx.onCopy() },
            { label: "Paste", shortcut: "Ctrl+V", disabled: () => !ctx.canPaste(), onClick: () => ctx.onPaste() },
            { type: "divider" },
            { label: "Select All", shortcut: "Ctrl+A", onClick: () => ctx.onSelectAll() },
            { type: "divider" },
            { label: "Find (on This Page)...", shortcut: "Ctrl+F", onClick: () => ctx.onFind() }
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

function getToolbarsItems(ctx) {
    return [
        { label: "Standard Buttons", checked: ctx.isToolbarVisible, onClick: ctx.onToggleToolbar },
        { label: "Address Bar", checked: ctx.isAddressBarVisible, onClick: ctx.onToggleAddressBar },
        { label: "Links", disabled: true },
        { type: "divider" },
        { label: "Lock the Toolbars", checked: true, disabled: true },
        { label: "Customize...", disabled: true }
    ];
}

function getExplorerBarItems(ctx) {
    const toggleItem = (key, label, shortcut) => ({
        label,
        ...(shortcut ? { shortcut } : {}),
        checked: () => ctx.isSidebarOpen(key),
        onClick: () => ctx.onToggleSidebar(key)
    });
    return [
        { label: "Search", disabled: true },
        toggleItem("favorites", "Favorites", "Ctrl+I"),
        { label: "Media", disabled: true },
        { label: "History", disabled: true },
        toggleItem("folders", "Folders")
    ];
}

function getViewMenuItems(ctx) {
    const toolbarsItem = { label: "Toolbars", submenu: getToolbarsItems(ctx) };
    const goToItem = { label: "Go To", submenu: getGoToMenuItems(ctx) };
    const statusBarItem = {
        label: "Status Bar",
        checked: ctx.isStatusBarVisible,
        onClick: ctx.onToggleStatusBar
    };
    const explorerBarItem = { label: "Explorer Bar", submenu: getExplorerBarItems(ctx) };

    if (ctx.getSnapshot().mode === "web") {
        return [
            toolbarsItem,
            statusBarItem,
            explorerBarItem,
            { type: "divider" },
            goToItem,
            { label: "Stop", shortcut: "Esc", onClick: ctx.onStop },
            { label: "Refresh", shortcut: "F5", onClick: ctx.onRefresh },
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
        toolbarsItem,
        statusBarItem,
        explorerBarItem,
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
        { label: "Refresh", onClick: ctx.onRefresh }
    ];
}

function mapFavoriteEntries(entries, ctx) {
    return entries.map((entry) => {
        if (entry.kind === "folder") {
            return {
                label: entry.label,
                icon: entry.icon,
                submenu: mapFavoriteEntries(entry.children, ctx)
            };
        }
        if (entry.kind === "url") {
            return {
                label: entry.label,
                icon: entry.icon,
                disabled: !entry.url,
                onClick: () => ctx.onOpenWebUrl(entry.url)
            };
        }
        return {
            label: entry.label,
            icon: entry.icon,
            onClick: () => ctx.onOpenFile(entry.path, entry.node)
        };
    });
}

function getFavoritesMenuItems(ctx) {
    const favoriteItems = mapFavoriteEntries(ctx.getFavorites(), ctx);
    return [
        { label: "Add to Favorites...", disabled: true },
        { label: "Organize Favorites...", disabled: true },
        ...(favoriteItems.length > 0 ? [{ type: "divider" }, ...favoriteItems] : [])
    ];
}

function getToolsMenuItems(ctx) {
    if (ctx.getSnapshot().mode === "web") {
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

function getHelpMenuItems(ctx) {
    if (ctx.getSnapshot().mode === "web") {
        return [
            { label: "Contents and Index", disabled: true },
            { label: "Tip of the Day", disabled: true },
            { label: "For Netscape Users", disabled: true },
            { label: "Online Support", disabled: true },
            { label: "Send Feedback", disabled: true },
            { type: "divider" },
            { label: "About Internet Explorer", onClick: ctx.onShowAboutIe }
        ];
    }
    return [
        { label: "Help and Support Center", disabled: true },
        { type: "divider" },
        { label: "Is this copy of Windows legal?", disabled: true },
        { label: "About Windows", onClick: ctx.onShowWindowsAbout }
    ];
}

export function getExplorerMenus(ctx) {
    return [
        { label: "File", items: () => getFileMenuItems(ctx) },
        { label: "Edit", items: () => getEditMenuItems(ctx) },
        { label: "View", items: () => getViewMenuItems(ctx) },
        { label: "Favorites", items: () => getFavoritesMenuItems(ctx) },
        { label: "Tools", items: () => getToolsMenuItems(ctx) },
        { label: "Help", items: () => getHelpMenuItems(ctx) }
    ];
}
