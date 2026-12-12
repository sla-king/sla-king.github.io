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

const DEFAULT_RECENT_DOCUMENTS = ["experience.txt", "about_me.txt"];
const MAX_RECENT_DOCUMENTS = 15;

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
        tooltip: "Opens your e-mail program so you can send or read a message.",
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
    ["cmd", "explorer-web", "notepad", "media-player"],
    ["email", "linkedin", "github"],
    ["minesweeper", "paint", "solitaire"]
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

    function recordRecentDocument(filename, content, filePath) {
        const key = (filePath || filename).toLowerCase();
        const existingIdx = recentDocuments.findIndex((doc) => doc.key === key);
        if (existingIdx !== -1) {
            recentDocuments.splice(existingIdx, 1);
        }
        recentDocuments.unshift({
            key,
            filename,
            displayName: filename.replace(/\.[^/.]+$/, ""),
            content: content || "",
            filePath: filePath || filename
        });
        if (recentDocuments.length > MAX_RECENT_DOCUMENTS) {
            recentDocuments.length = MAX_RECENT_DOCUMENTS;
        }
    }

    function openTextDocument(filename, content, filePath = filename) {
        recordRecentDocument(filename, content, filePath);
        return apps.openNotepad?.(filename, content, filePath) ?? null;
    }

    // Opens a VFS file in Media Player, Picture Viewer, Internet Explorer, or Notepad
    function openFileNode(targetPath, node = getNode(targetPath), { autoplay = true } = {}) {
        if (!isFileNode(node)) return false;

        const fileName = targetPath[targetPath.length - 1];
        const fullPath = getPathString(targetPath);

        if (isAudioFile(fileName)) {
            apps.openMediaPlayer?.({ trackPath: fullPath, autoplay });
        } else if (isImageFile(fileName)) {
            apps.openPictureViewer?.({ imagePath: fullPath });
        } else if (isUrlFile(fileName)) {
            const url = parseUrlFileContent(node.content);
            if (url) apps.openWebExplorer?.({ url });
        } else if (isExecutableFile(fileName)) {
            return openExecutable(fileName);
        } else {
            openTextDocument(fileName, node.content, fullPath);
        }
        return true;
    }

    function getRecentDocuments() {
        return [...recentDocuments];
    }

    function resetRecentDocuments() {
        recentDocuments.length = 0;
        for (const filename of DEFAULT_RECENT_DOCUMENTS) {
            const pathParts = [...HOME_PATH, "My Documents", filename];
            const node = getNode(pathParts);
            if (isFileNode(node)) {
                recordRecentDocument(filename, node.content, getPathString(pathParts));
            }
        }
    }

    function openRecentDocument(doc) {
        if (!doc) return null;
        playMenuSound?.();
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
