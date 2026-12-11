import {
    DRIVE_TOTAL_BYTES,
    HOME_PATH,
    getDriveFreeBytes,
    getNodeSize,
    isAudioFile,
    isExecutableFile,
    isFileNode,
    isFolderNode,
    isImageFile,
    isUrlFile
} from '../filesystem.js';

export const MY_DOCUMENTS_TOOLTIP = "Contains letters, reports, and other documents and files.";
export const SHARED_DOCUMENTS_TOOLTIP = "Contains files and folders shared between users of this computer";

const MAX_TOOLTIP_LINE_LENGTH = 64;

const SPECIAL_FOLDERS = {
    "my documents": {
        large: "assets/folder_documents.png",
        small: "assets/folder_documents_16.png"
    },
    "my music": {
        large: "assets/folder_music.png",
        small: "assets/folder_music_16.png",
        tooltip: "Contains music and other audio files"
    },
    "my pictures": {
        large: "assets/folder_pictures.png",
        small: "assets/folder_pictures_16.png",
        tooltip: "Contains digital photos, images, and graphic files."
    },
    "favorites": {
        large: "assets/folder_favorites.png",
        small: "assets/folder_favorites_16.png"
    }
};

const FILE_TYPE_LABELS = {
    txt: "Text Document",
    bat: "MS-DOS Batch File",
    sys: "System File",
    mp3: "MP3 Format Sound",
    wma: "Windows Media Audio file",
    wav: "Wave Sound",
    ogg: "Ogg Vorbis Audio",
    png: "PNG Image",
    jpg: "JPEG Image",
    jpeg: "JPEG Image",
    gif: "GIF Image",
    bmp: "Bitmap Image",
    url: "Internet Shortcut",
    exe: "Application"
};

const EXECUTABLE_ICONS = {
    "iexplore.exe": "assets/app_explorer.png",
    "msimn.exe": "assets/app_outlook.png",
    "wmplayer.exe": "assets/app_media_player.png",
    "explorer.exe": "assets/app_my_computer.png",
    "cmd.exe": "assets/app_command_prompt.png",
    "notepad.exe": "assets/app_notepad.png",
    "mspaint.exe": "assets/app_mspaint.png",
    "winmine.exe": "assets/app_minesweeper.png",
    "sol.exe": "assets/app_solitaire.png"
};

const HIDDEN_ROOT_FILES = new Set(["autoexec.bat", "config.sys"]);

function getSpecialFolder(path, scope = "disk") {
    const folderName = path[path.length - 1]?.toLowerCase();
    const hasHomePrefix = HOME_PATH.every((part, i) => path[i]?.toLowerCase() === part.toLowerCase());
    if (!hasHomePrefix || !folderName) {
        return null;
    }

    const isHomeChild = path.length === HOME_PATH.length + 1;
    const isMyDocsChild =
        path.length === HOME_PATH.length + 2 &&
        path[HOME_PATH.length]?.toLowerCase() === "my documents";

    if (isHomeChild) {
        if (folderName === "favorites" || (folderName === "my documents" && scope === "desktop")) {
            return SPECIAL_FOLDERS[folderName];
        }
        return null;
    }
    if (isMyDocsChild && (folderName === "my music" || folderName === "my pictures")) {
        return SPECIAL_FOLDERS[folderName];
    }
    return null;
}

export function getFolderIcon(path, small = false, scope = "disk") {
    if (path.length === 1 && path[0].toUpperCase() === "C:") {
        return small ? "assets/file_c_drive_16.png" : "assets/file_c_drive.png";
    }
    const match = getSpecialFolder(path, scope);
    if (match) return small ? match.small : match.large;
    return small ? "assets/folder_base_16.png" : "assets/folder_base.png";
}

export function getNodeIcon(itemPath, name, value) {
    if (isFolderNode(value)) return getFolderIcon(itemPath);
    if (isAudioFile(name)) return "assets/file_sound.png";
    if (isImageFile(name)) return "assets/file_image.png";
    if (isUrlFile(name)) return "assets/file_internet_doc.png";
    if (isExecutableFile(name)) return EXECUTABLE_ICONS[name.toLowerCase()] || "assets/file_text_doc.png";
    return "assets/file_text_doc.png";
}

export function isHiddenExplorerItem(parentPath, name, value) {
    return parentPath.length === 1 &&
        parentPath[0].toUpperCase() === "C:" &&
        isFileNode(value) &&
        HIDDEN_ROOT_FILES.has(name.toLowerCase());
}

function formatTooltipSize(bytes) {
    if (bytes < 1024) return `${bytes} bytes`;
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024;
    let unitIdx = 0;
    while (value >= 1024 && unitIdx < units.length - 1) {
        value /= 1024;
        unitIdx++;
    }
    return `${value >= 100 ? Math.round(value) : Number(value.toFixed(2))} ${units[unitIdx]}`;
}

function formatTooltipDate(dateStr) {
    return dateStr
        .replace(/\s+/g, " ")
        .replace(/^0/, "")
        .replace(/\/0/g, "/")
        .replace(/ 0(\d:)/, " $1");
}

function getFileTypeLabel(filename) {
    const ext = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
    if (FILE_TYPE_LABELS[ext]) return FILE_TYPE_LABELS[ext];
    if (isAudioFile(filename)) return "Audio File";
    if (isImageFile(filename)) return "Image File";
    return "File";
}

export function getDriveTooltip(drive = "C:") {
    return `Free Space: ${formatTooltipSize(getDriveFreeBytes(drive))}\nTotal Size: ${formatTooltipSize(DRIVE_TOTAL_BYTES)}`;
}

export function getItemTooltip(path, name, value) {
    if (isFileNode(value)) {
        const type = getFileTypeLabel(name);
        const dateModified = formatTooltipDate(value.date);
        const size = formatTooltipSize(value.size);
        return `Type: ${type}\nDate Modified: ${dateModified}\nSize: ${size}`;
    }

    const lines = [];
    const special = getSpecialFolder(path);
    if (special?.tooltip) {
        lines.push(special.tooltip);
    }

    const entries = Object.entries(value).filter(([k, v]) => !isHiddenExplorerItem(path, k, v));
    const childFolders = entries.filter(([, v]) => isFolderNode(v)).map(([k]) => k);
    const childFiles = entries.filter(([, v]) => isFileNode(v)).map(([k]) => k);
    if (childFolders.length === 0 && childFiles.length === 0) {
        lines.push("Folder is empty");
        return lines.join("\n");
    }

    lines.push(`Size: ${formatTooltipSize(getNodeSize(value))}`);
    if (childFolders.length > 0) {
        lines.push(`Folders: ${childFolders.join(", ")}`);
    }
    if (childFiles.length > 0) {
        lines.push(`Files: ${childFiles.join(", ")}`);
    }
    return lines.join("\n");
}

export function truncateTooltipLines(tooltip, maxLength = MAX_TOOLTIP_LINE_LENGTH) {
    return tooltip
        .split("\n")
        .map((line) => (
            line.length > maxLength
                ? `${line.slice(0, maxLength - 3).trimEnd()}...`
                : line
        ))
        .join("\n");
}
