import {
    HOME_PATH,
    getNode,
    getPathString,
    isAudioFile,
    isExecutableFile,
    isFileNode,
    isImageFile,
    isUrlFile,
    parseUrlFileContent
} from './filesystem.js';

const DEFAULT_RECENT_DOCUMENTS = [[...HOME_PATH, "Favorites", "sla-king's homepage.url"]];
const MAX_RECENT_DOCUMENTS = 10;

function getRecentDocumentIcon(filename) {
    if (isAudioFile(filename)) return "assets/shell/file_audio_16.png";
    if (isImageFile(filename)) return "assets/shell/file_image_16.png";
    if (isUrlFile(filename)) return "assets/shell/file_url_16.png";
    return "assets/shell/file_text_16.png";
}

export const EXTERNAL_LINKS = {
    email: {
        name: "sla-king's Email",
        buttonText: "Open Email",
        icon: "assets/apps/outlook_express.png",
        url: "mailto:alex.l.seidinger@gmail.com",
        matchPrefix: "mailto:"
    },
    linkedin: {
        name: "sla-king's LinkedIn",
        buttonText: "Visit LinkedIn",
        icon: "assets/apps/linkedin.png",
        url: "https://www.linkedin.com/in/alexanderseidinger",
        matchHost: "linkedin.com"
    },
    github: {
        name: "sla-king's GitHub",
        buttonText: "Visit GitHub",
        icon: "assets/apps/github.png",
        url: "https://github.com/sla-king",
        matchHost: "github.com"
    }
};

// Apps, links, and folders shown in the Start Menu and All Programs
export const APP_CATALOG = {
    "explorer-web": {
        name: "Internet Explorer",
        icon: "assets/apps/internet_explorer_16.png",
        tooltip: "Opens your Internet browser.",
        open: (apps) => apps.openWebExplorer?.()
    },
    email: {
        name: "E-mail",
        icon: "assets/apps/outlook_express_16.png",
        tooltip: "Visit sla-king's e-mail.",
        isLinkDialog: true
    },
    cmd: {
        name: "Command Prompt",
        icon: "assets/apps/command_prompt_16.png",
        tooltip: "Performs text-based (command-line) functions.",
        open: (apps) => apps.openTerminal?.()
    },
    notepad: {
        name: "Notepad",
        icon: "assets/apps/notepad_16.png",
        tooltip: "Creates and edits text files using basic text formatting.",
        open: (apps) => apps.openBlankNotepad?.()
    },
    paint: {
        name: "Paint",
        icon: "assets/apps/paint_16.png",
        tooltip: "Creates and edits drawings, and displays and edits scanned photos.",
        open: (apps) => apps.openPaint?.()
    },
    "media-player": {
        name: "Windows Media Player",
        icon: "assets/apps/media_player_16.png",
        tooltip: "Plays your digital media including music, videos, CDs, DVDs, and Internet Radio.",
        open: (apps) => apps.openMediaPlayer?.()
    },
    linkedin: {
        name: "LinkedIn",
        icon: "assets/apps/linkedin.png",
        tooltip: "Visit sla-king's LinkedIn profile.",
        isLinkDialog: true
    },
    github: {
        name: "GitHub",
        icon: "assets/apps/github.png",
        tooltip: "Visit sla-king's GitHub profile.",
        isLinkDialog: true
    },
    minesweeper: {
        name: "Minesweeper",
        icon: "assets/apps/minesweeper_16.png",
        tooltip: "Begins a game of Minesweeper.",
        open: (apps) => apps.openMinesweeper?.()
    },
    solitaire: {
        name: "Solitaire",
        icon: "assets/apps/solitaire_16.png",
        tooltip: "Begins the Solitaire card game.",
        open: (apps) => apps.openSolitaire?.()
    },
    documents: {
        name: "My Documents",
        tooltip: "Opens the My Documents folder, where you can store letters, reports, notes, and other kinds of documents.",
        open: (apps) => apps.openExplorer?.()
    },
    pictures: {
        name: "My Pictures",
        tooltip: "Opens the My Pictures folder, where you can store digital photos, images, and graphics files.",
        open: (apps) => apps.openExplorer?.([...HOME_PATH, "My Documents", "My Pictures"])
    },
    music: {
        name: "My Music",
        tooltip: "Opens the My Music folder, where you can store music and other audio files.",
        open: (apps) => apps.openExplorer?.([...HOME_PATH, "My Documents", "My Music"])
    },
    computer: {
        name: "My Computer",
        tooltip: "Gives access to, and information about, the disk drives, cameras, scanners, and other hardware connected to your computer.",
        open: (apps) => apps.openMyComputer?.()
    }
};

const EXECUTABLE_ACTIONS = {
    "iexplore.exe": "explorer-web",
    "msimn.exe": "email",
    "wmplayer.exe": "media-player",
    "cmd.exe": "cmd",
    "notepad.exe": "notepad",
    "mspaint.exe": "paint",
    "winmine.exe": "minesweeper",
    "sol.exe": "solitaire"
};

export const ALL_PROGRAMS_SECTIONS = [
    ["email", "linkedin", "github"],
    ["cmd", "explorer-web", "media-player", "minesweeper", "notepad", "paint", "solitaire"]
];

export function createLauncher({ openLink, apps = {}, playMenuSound } = {}) {
    const recentDocuments = [];

    function dispatchCatalogAction(action, { withMenuSound = false } = {}) {
        const entry = APP_CATALOG[action];
        if (!entry) return false;
        if (entry.isLinkDialog) {
            openLink?.(action);
            return true;
        }
        if (withMenuSound) playMenuSound?.();
        entry.open?.(apps);
        return true;
    }

    function launchAppAction(action) {
        return dispatchCatalogAction(action, { withMenuSound: true });
    }

    function openExecutable(fileName) {
        const key = String(fileName || "").toLowerCase();
        if (key === "explorer.exe") {
            apps.openExplorer?.();
            return true;
        }
        const action = EXECUTABLE_ACTIONS[key];
        return action ? dispatchCatalogAction(action) : false;
    }

    function recordRecentDocument(
        filename,
        content,
        filePath,
        { targetPath = null, icon = getRecentDocumentIcon(filename) } = {}
    ) {
        const key = (filePath || filename).toLowerCase();
        const existingIdx = recentDocuments.findIndex((doc) => doc.key === key);
        if (existingIdx !== -1) {
            recentDocuments.splice(existingIdx, 1);
        }
        recentDocuments.unshift({
            key,
            filename,
            displayName: filename.replace(/\.[^/.]+$/, ""),
            icon,
            content: content || "",
            filePath: filePath || filename,
            pathParts: Array.isArray(targetPath) ? [...targetPath] : null
        });
        if (recentDocuments.length > MAX_RECENT_DOCUMENTS) {
            recentDocuments.length = MAX_RECENT_DOCUMENTS;
        }
    }

    function openAndRecord(opener, filename, content, filePath, recentOptions) {
        const opened = opener();
        if (opened === null) return null;
        recordRecentDocument(filename, content, filePath, recentOptions);
        return opened;
    }

    function openTextDocument(filename, content, filePath = filename) {
        return openAndRecord(
            () => apps.openNotepad?.(filename, content, filePath),
            filename,
            content,
            filePath,
            { icon: "assets/shell/file_text_16.png" }
        );
    }

    // Opens a VFS file in Media Player, Picture Viewer, Internet Explorer, or Notepad
    function openFileNode(targetPath, node = getNode(targetPath), { autoplay = true } = {}) {
        if (!isFileNode(node)) return false;

        const fileName = targetPath[targetPath.length - 1];
        const fullPath = getPathString(targetPath);
        if (isExecutableFile(fileName)) return openExecutable(fileName);

        const openNodeDoc = (opener) =>
            openAndRecord(opener, fileName, node.content, fullPath, { targetPath }) !== null;

        if (isAudioFile(fileName)) {
            return openNodeDoc(() => apps.openMediaPlayer?.({ trackPath: fullPath, autoplay }));
        }
        if (isImageFile(fileName)) {
            return openNodeDoc(() => apps.openPictureViewer?.({ imagePath: fullPath }));
        }
        if (isUrlFile(fileName)) {
            const url = parseUrlFileContent(node.content);
            return !url || openNodeDoc(() => apps.openWebExplorer?.({ url }));
        }
        return openTextDocument(fileName, node.content, fullPath) !== null;
    }

    function getRecentDocuments() {
        return [...recentDocuments];
    }

    function resetRecentDocuments() {
        recentDocuments.length = 0;
        for (const pathParts of DEFAULT_RECENT_DOCUMENTS) {
            const node = getNode(pathParts);
            if (isFileNode(node)) {
                const filename = pathParts[pathParts.length - 1];
                recordRecentDocument(filename, node.content, getPathString(pathParts), { targetPath: pathParts });
            }
        }
    }

    function openRecentDocument(doc) {
        if (!doc) return null;
        playMenuSound?.();
        if (doc.pathParts) {
            return openFileNode(doc.pathParts);
        }
        return openTextDocument(doc.filename, doc.content, doc.filePath);
    }

    resetRecentDocuments();

    return {
        actions: APP_CATALOG,
        sections: ALL_PROGRAMS_SECTIONS,
        externalLinks: EXTERNAL_LINKS,
        launchAppAction,
        openFileNode,
        openTextDocument,
        recordRecentDocument,
        getRecentDocuments,
        resetRecentDocuments,
        openRecentDocument
    };
}
