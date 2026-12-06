import {
    getNode,
    getPathString,
    isFileNode,
    isFolderNode
} from '../filesystem.js';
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
import { openFileNode } from '../launcher.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';

export const EXPLORER_STATUS_BAR_FIELDS = [
    {
        key: "message",
        className: "xp-status-message",
        icon: "assets/file_internet_doc_16.png",
        text: ""
    },
    {
        key: "bytes",
        className: "xp-status-pane xp-status-pane-bytes xp-status-extra",
        keepEmpty: true
    },
    ...Array.from({ length: 4 }, (_unused, index) => ({
        key: `web-pane-${index}`,
        group: "web-pane",
        className: "xp-status-pane",
        keepEmpty: true
    })),
    {
        key: "info",
        className: "xp-status-info xp-status-my-computer",
        icon: "assets/nav_internet_16.png",
        text: "Internet"
    }
];

function createExplorerItem(label, iconSrc, tooltip, onDoubleClick) {
    const item = document.createElement("div");
    item.className = "explorer-item";
    item.title = truncateTooltipLines(tooltip);

    const icon = document.createElement("img");
    icon.className = "explorer-icon";
    icon.src = iconSrc;
    icon.alt = "";
    icon.draggable = false;

    const text = document.createElement("div");
    text.textContent = label;

    item.append(icon, text);
    item.addEventListener("dblclick", onDoubleClick);
    return item;
}

function showExplorerItemsSurface(explorer, isComputer) {
    explorer.explorerFrame.hidden = true;
    if (explorer.webErrorEl) explorer.webErrorEl.hidden = true;
    explorer.explItems.hidden = false;
    explorer.explItems.classList.toggle("explorer-computer-view", isComputer);
    explorer.explItems.innerHTML = "";
}

export function updateExplorerStatusBar(explorer) {
    const isWeb = explorer.mode === "web";
    explorer.statusBarEl?.classList.toggle("xp-status-bar-web", isWeb);
    explorer.statusBarEl?.classList.toggle("xp-status-bar-folder", !isWeb);
    explorer.setStatusGroupVisible("web-pane", isWeb);

    if (isWeb) {
        explorer.setStatusText(
            explorer.isWebError ? "The page cannot be displayed" : "Done",
            "assets/file_internet_doc_16.png"
        );
        explorer.setStatusField("bytes", "");
        explorer.setStatusInfo("Internet", "assets/nav_internet_16.png");
        return;
    }

    explorer.setStatusInfo("My Computer", "assets/app_my_computer_16.png");

    if (explorer.mode === "computer") {
        const count = explorer.explItems?.querySelectorAll(".explorer-item").length || 0;
        explorer.setStatusText(`${count} object${count === 1 ? "" : "s"}`, "");
        explorer.setStatusField("bytes", "");
        return;
    }

    const path = explorer.path;
    const node = getNode(path);
    const entries = isFolderNode(node)
        ? Object.entries(node).filter(([name, value]) => !isHiddenExplorerItem(path, name, value))
        : [];
    const bytes = entries.reduce(
        (total, [, value]) => total + (isFileNode(value) ? value.size : 0),
        0
    );

    explorer.setStatusText(`${entries.length} object${entries.length === 1 ? "" : "s"}`, "");
    explorer.setStatusField("bytes", `${bytes.toLocaleString("en-US")} bytes`);
}

export function renderWebView(explorer, { resolvedUrl, resolvedSrc, isError }) {
    explorer.explItems.hidden = true;
    explorer.explorerFrame.hidden = isError;
    if (explorer.webErrorEl) explorer.webErrorEl.hidden = !isError;
    if (!isError && explorer.explorerFrame.getAttribute("src") !== resolvedSrc) {
        explorer.explorerFrame.setAttribute("src", resolvedSrc);
    }
    explorer.addressIcon?.setAttribute("src", "assets/file_internet_doc_16.png");
    explorer.addressInput.value = resolvedUrl;

    const title = isError
        ? "Cannot find server - Microsoft Internet Explorer"
        : `${resolvedUrl} - Microsoft Internet Explorer`;
    explorer.setTitle(title, "assets/file_internet_doc_16.png");
}

export function renderComputerView(explorer, defaultFolderPath) {
    showExplorerItemsSurface(explorer, true);
    explorer.addressIcon?.setAttribute("src", "assets/app_my_computer_16.png");
    explorer.addressInput.value = "My Computer";
    explorer.setTitle("My Computer", "assets/app_my_computer_16.png");

    const appendSection = (heading, items) => {
        const section = document.createElement("div");
        section.className = "explorer-section";

        const header = document.createElement("div");
        header.className = "explorer-section-header";
        header.textContent = heading;

        const grid = document.createElement("div");
        grid.className = "explorer-section-items";
        for (const item of items) {
            grid.appendChild(
                createExplorerItem(item.label, item.icon, item.tooltip, item.onDoubleClick)
            );
        }

        section.append(header, grid);
        explorer.explItems.appendChild(section);
    };

    const sharedDocsPath = ["C:", "Documents and Settings", "All Users", "Documents"];
    appendSection("Files Stored on This Computer", [
        {
            label: "Shared Documents",
            icon: "assets/folder_base.png",
            tooltip: SHARED_DOCUMENTS_TOOLTIP,
            onDoubleClick: () => {
                playSound(SOUNDS.START_NAVIGATION);
                explorer.renderFolder(sharedDocsPath);
            }
        },
        {
            label: "sla-king's Documents",
            icon: "assets/folder_base.png",
            tooltip: MY_DOCUMENTS_TOOLTIP,
            onDoubleClick: () => {
                playSound(SOUNDS.START_NAVIGATION);
                explorer.renderFolder([...defaultFolderPath]);
            }
        }
    ]);

    appendSection("Hard Disk Drives", [
        {
            label: "Local Disk (C:)",
            icon: "assets/file_c_drive.png",
            tooltip: getDriveTooltip("C:"),
            onDoubleClick: () => {
                playSound(SOUNDS.START_NAVIGATION);
                explorer.renderFolder(["C:"]);
            }
        }
    ]);
}

export function renderFolderView(explorer, path, node) {
    showExplorerItemsSurface(explorer, false);

    const smallFolderIcon = getFolderIcon(path, true);
    explorer.addressIcon?.setAttribute("src", smallFolderIcon);
    explorer.addressInput.value = getPathString(path);

    const currentFolder = path.length === 1
        ? `Local Disk (${path[0]})`
        : (path[path.length - 1] || "Explorer");
    explorer.setTitle(currentFolder, smallFolderIcon);

    for (const [key, value] of Object.entries(node)) {
        if (isHiddenExplorerItem(path, key, value)) continue;
        const itemPath = [...path, key];
        const itemIcon = getNodeIcon(itemPath, key, value);
        const itemTooltip = getItemTooltip(itemPath, key, value);

        explorer.explItems.appendChild(
            createExplorerItem(key, itemIcon, itemTooltip, () => {
                if (isFolderNode(value)) {
                    playSound(SOUNDS.START_NAVIGATION);
                    explorer.renderFolder(itemPath);
                } else {
                    openFileNode(itemPath, value, { autoplay: true });
                }
            })
        );
    }
}
