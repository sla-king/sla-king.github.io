import {
    HOME_PATH,
    getNode,
    getPathString,
    isAudioFile,
    isFileNode,
    isImageFile,
    isUrlFile,
    parseUrlFileContent
} from './filesystem.js';
import { SOUNDS, playSound } from './os/AudioMixer.js';
import { openLinkDialog } from './os/DialogManager.js';
import { openTerminal } from './apps/TerminalApp.js';
import { openExplorer, openMyComputer, openWebExplorer } from './apps/ExplorerWindow.js';
import { openBlankNotepad, openNotepad } from './apps/NotepadWindow.js';
import { openMediaPlayer } from './apps/MediaPlayerApp.js';
import { openPictureViewer } from './apps/PictureViewerApp.js';
import { openMinesweeper } from './apps/MinesweeperApp.js';
import { openSolitaire } from './apps/SolitaireApp.js';
import { openPaint } from './apps/PaintApp.js';

const DEFAULT_RECENT_DOCUMENTS = ["experience.txt", "about_me.txt"];
const recentDocuments = [];

// Apps and folders shown in the Start Menu and All Programs
export const APP_ACTIONS = {
    "explorer-web": {
        name: "Internet Explorer",
        icon: "assets/app_explorer_16.png",
        tooltip: "Opens your Internet browser.",
        launch: () => openWebExplorer()
    },
    email: {
        name: "E-mail",
        icon: "assets/app_outlook.png",
        tooltip: "Opens your e-mail program so you can send or read a message.",
        isLinkDialog: true,
        launch: () => openLinkDialog("email")
    },
    cmd: {
        name: "Command Prompt",
        icon: "assets/app_command_prompt_16.png",
        tooltip: "Performs text-based (command-line) functions.",
        launch: () => openTerminal()
    },
    notepad: {
        name: "Notepad",
        icon: "assets/app_notepad_16.png",
        tooltip: "Creates and edits text files using basic text formatting.",
        launch: () => openBlankNotepad()
    },
    paint: {
        name: "Paint",
        icon: "assets/app_mspaint_16.png",
        tooltip: "Creates and edits drawings, and displays and edits scanned photos.",
        launch: () => openPaint()
    },
    "media-player": {
        name: "Windows Media Player",
        icon: "assets/app_media_player_16.png",
        tooltip: "Plays your digital media including music, videos, CDs, DVDs, and Internet Radio.",
        launch: () => openMediaPlayer()
    },
    linkedin: {
        name: "LinkedIn",
        icon: "assets/app_linkedin.png",
        tooltip: "Visit sla-king's LinkedIn profile.",
        isLinkDialog: true,
        launch: () => openLinkDialog("linkedin")
    },
    github: {
        name: "GitHub",
        icon: "assets/app_github.png",
        tooltip: "Visit sla-king's GitHub profile.",
        isLinkDialog: true,
        launch: () => openLinkDialog("github")
    },
    minesweeper: {
        name: "Minesweeper",
        icon: "assets/app_minesweeper_16.png",
        tooltip: "Begins a game of Minesweeper.",
        launch: () => openMinesweeper()
    },
    solitaire: {
        name: "Solitaire",
        icon: "assets/app_solitaire_16.png",
        tooltip: "Begins the Solitaire card game.",
        launch: () => openSolitaire()
    },
    documents: {
        name: "My Documents",
        launch: () => openExplorer()
    },
    pictures: {
        name: "My Pictures",
        launch: () => openExplorer([...HOME_PATH, "My Documents", "My Pictures"])
    },
    music: {
        name: "My Music",
        launch: () => openExplorer([...HOME_PATH, "My Documents", "My Music"])
    },
    computer: {
        name: "My Computer",
        launch: () => openMyComputer()
    }
};

export const ALL_PROGRAMS_SECTIONS = [
    ["cmd", "explorer-web", "notepad", "media-player"],
    ["email", "linkedin", "github"],
    ["minesweeper", "paint", "solitaire"]
];

export function launchAppAction(action) {
    const entry = APP_ACTIONS[action];
    if (!entry) return;
    if (!entry.isLinkDialog) {
        playSound(SOUNDS.MENU_COMMAND);
    }
    entry.launch();
}

// Opens a file in Media Player, Picture Viewer, Internet Explorer, or Notepad based on its extension
export function openFileNode(targetPath, node = getNode(targetPath), { autoplay = true } = {}) {
    if (!isFileNode(node)) return false;

    const fileName = targetPath[targetPath.length - 1];
    const fullPath = getPathString(targetPath);

    if (isAudioFile(fileName)) {
        openMediaPlayer({ trackPath: fullPath, autoplay });
    } else if (isImageFile(fileName)) {
        openPictureViewer({ imagePath: fullPath });
    } else if (isUrlFile(fileName)) {
        const url = parseUrlFileContent(node.content);
        if (url) openWebExplorer({ url });
    } else {
        openTextDocument(fileName, node.content, fullPath);
    }
    return true;
}

export function openTextDocument(filename, content, filePath = filename) {
    recordRecentDocument(filename, content, filePath);
    return openNotepad(filename, content, filePath);
}

export function recordRecentDocument(filename, content, filePath) {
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
    if (recentDocuments.length > 15) {
        recentDocuments.length = 15;
    }
}

export function getRecentDocuments() {
    return [...recentDocuments];
}

export function initRecentDocuments() {
    for (const filename of DEFAULT_RECENT_DOCUMENTS) {
        const pathParts = [...HOME_PATH, "My Documents", filename];
        const node = getNode(pathParts);
        if (isFileNode(node)) {
            recordRecentDocument(filename, node.content, getPathString(pathParts));
        }
    }
}

export function openRecentDocument(doc) {
    if (!doc) return;
    playSound(SOUNDS.MENU_COMMAND);
    openTextDocument(doc.filename, doc.content, doc.filePath);
}
