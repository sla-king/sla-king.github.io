import {
    DEFAULT_FILE_DATE,
    getPathString,
    resolvePath,
    getNode,
    isFileNode,
    isFolderNode,
    getDriveFreeBytes,
    getLatestDateInNode
} from './filesystem.js';
import { isWebUrl } from './webRoutes.js';

const HIDDEN_COMMAND_COMPLETIONS = new Set(["explorer", "notepad"]);
const PATH_BASE_COMMANDS = new Set(["cd", "dir", "explorer", "notepad", "start", "type"]);

const ALIASES = [
    ["cat", "type"],
    ["chdir", "cd"],
    ["clear", "cls"],
    ["Clear-Host", "cls"],
    ["explorer.exe", "explorer"],
    ["gc", "type"],
    ["gci", "dir"],
    ["Get-ChildItem", "dir"],
    ["Get-Content", "type"],
    ["Get-Help", "help"],
    ["ii", "start"],
    ["Invoke-Item", "start"],
    ["ls", "dir"],
    ["man", "help"],
    ["notepad.exe", "notepad"],
    ["saps", "start"],
    ["Set-Location", "cd"],
    ["sl", "cd"],
    ["Start-Process", "start"]
];

function parseArgs(input) {
    const parts = [];
    let current = "";
    let inQuotes = false;

    for (const char of input) {
        if (char === '"') {
            inQuotes = !inQuotes;
        } else if (char === " " && !inQuotes) {
            if (current) {
                parts.push(current);
                current = "";
            }
        } else {
            current += char;
        }
    }
    if (current) parts.push(current);
    return parts;
}

function resolveFileTarget(args, context) {
    const pathString = args.join(" ");
    if (!pathString) {
        context.print("The syntax of the command is incorrect.\n");
        return null;
    }

    const targetPath = resolvePath(pathString, context.cwd);
    const node = getNode(targetPath);

    if (node === null) {
        context.print("The system cannot find the file specified.\n");
        return null;
    }
    if (isFolderNode(node)) {
        context.print("Access is denied.\n");
        return null;
    }

    return { targetPath, node };
}

export function createCommandInterpreter({
    openExplorer,
    openWebExplorer,
    openFileNode,
    openTextDocument
} = {}) {
    function openTarget(pathString, context, notFoundMessage) {
        if (isWebUrl(pathString)) {
            openWebExplorer?.({ url: pathString });
            return;
        }

        const targetPath = resolvePath(pathString, context.cwd);
        const node = getNode(targetPath);

        if (node === null) {
            context.print(notFoundMessage);
            return;
        }

        if (isFolderNode(node)) {
            openExplorer?.(targetPath);
            return;
        }

        openFileNode?.(targetPath, node, { autoplay: true });
    }

    const baseCommands = {
        help: (args, context) => {
            context.print("CD        Displays the name of or changes the current directory.");
            context.print("CLS       Clears the screen.");
            context.print("DIR       Displays a list of files and subdirectories in a directory.");
            context.print("EXIT      Quits the CMD.EXE program (command interpreter).");
            context.print("START     Starts a separate window to run a specified program or command.");
            context.print("TYPE      Displays the contents of a text file.");
            context.print("");
        },

        cd: (args, context) => {
            const pathString = args.join(" ");
            if (!pathString) {
                context.print(getPathString(context.cwd));
                return;
            }

            const targetPath = resolvePath(pathString, context.cwd);
            const node = getNode(targetPath);

            if (node === null || isFileNode(node)) {
                context.print("The system cannot find the path specified.\n");
                return;
            }

            context.setCwd(targetPath);
        },

        cls: (args, context) => {
            context.clearScreen();
        },

        dir: (args, context) => {
            const pathString = args.join(" ");
            const targetPath = pathString ? resolvePath(pathString, context.cwd) : context.cwd;
            const node = getNode(targetPath);

            if (node === null || isFileNode(node)) {
                context.print("File Not Found\n");
                return;
            }

            context.print(" Volume in drive C has no label.");
            context.print(" Volume Serial Number is 0CB7-868B\n");
            context.print(` Directory of ${getPathString(targetPath)}\n`);

            let fileCount = 0;
            let dirCount = 0;
            let currentDirBytes = 0;

            if (targetPath.length > 1) {
                const dotTime = getLatestDateInNode(node, DEFAULT_FILE_DATE);
                const parentNode = getNode(targetPath.slice(0, -1));
                const dotdotTime = parentNode ? getLatestDateInNode(parentNode, DEFAULT_FILE_DATE) : DEFAULT_FILE_DATE;

                context.print(`${dotTime}    <DIR>          .`);
                context.print(`${dotdotTime}    <DIR>          ..`);
                dirCount += 2;
            }

            for (const [key, value] of Object.entries(node)) {
                if (isFolderNode(value)) {
                    const folderTime = getLatestDateInNode(value, DEFAULT_FILE_DATE);
                    context.print(`${folderTime}    <DIR>          ${key}`);
                    dirCount++;
                } else {
                    const time = value.date;
                    const size = value.size;
                    currentDirBytes += size;
                    context.print(`${time}    ${size.toLocaleString("en-US").padStart(14)} ${key}`);
                    fileCount++;
                }
            }

            const freeBytes = getDriveFreeBytes(targetPath[0]);
            const fileSummaryCount = fileCount.toString().padStart(16);
            const dirSummaryCount = dirCount.toString().padStart(16);
            const fileSummaryBytes = currentDirBytes.toLocaleString("en-US").padStart(15);
            const freeSummaryBytes = freeBytes.toLocaleString("en-US").padStart(15);
            context.print(`${fileSummaryCount} File(s)${fileSummaryBytes} bytes`);
            context.print(`${dirSummaryCount} Dir(s) ${freeSummaryBytes} bytes free\n`);
        },

        exit: (args, context) => {
            context.closeWindow();
        },

        explorer: (args, context) => {
            const pathString = args.join(" ").trim();
            if (!pathString) {
                openExplorer?.();
                return;
            }

            openTarget(pathString, context, "The system cannot find the path specified.\n");
        },

        notepad: (args, context) => {
            const target = resolveFileTarget(args, context);
            if (!target) return;

            const fileName = target.targetPath[target.targetPath.length - 1];
            openTextDocument?.(fileName, target.node.content, getPathString(target.targetPath));
        },

        start: (args, context) => {
            if (args.length === 0) {
                context.print("The syntax of the command is incorrect.\n");
                return;
            }

            const first = args[0].toLowerCase();
            if (first === "explorer" || first === "explorer.exe") {
                baseCommands.explorer(args.slice(1), context);
                return;
            }
            if (first === "notepad" || first === "notepad.exe") {
                baseCommands.notepad(args.slice(1), context);
                return;
            }
            if ((first === "iexplore" || first === "iexplore.exe") && args.length === 1) {
                openWebExplorer?.();
                return;
            }

            openTarget(args.join(" ").trim(), context, "The system cannot find the file specified.\n");
        },

        type: (args, context) => {
            const target = resolveFileTarget(args, context);
            if (!target) return;

            context.print(target.node.content ? `${target.node.content}\n` : "");
        }
    };

    const commandNames = [...Object.keys(baseCommands), ...ALIASES.map(([alias]) => alias)];
    const commandLookup = new Map();
    for (const [name, fn] of Object.entries(baseCommands)) {
        commandLookup.set(name.toLowerCase(), {
            fn,
            takesPath: PATH_BASE_COMMANDS.has(name)
        });
    }
    for (const [alias, target] of ALIASES) {
        commandLookup.set(alias.toLowerCase(), {
            fn: baseCommands[target],
            takesPath: PATH_BASE_COMMANDS.has(target)
        });
    }

    function execute(rawLine, context) {
        const trimmed = (rawLine || "").trim();
        if (!trimmed) return true;

        const [cmdName, ...args] = parseArgs(trimmed);
        if (!cmdName) return true;

        const entry = commandLookup.get(cmdName.toLowerCase());
        if (!entry) {
            context.print(`'${cmdName}' is not recognized as an internal or external command,\noperable program or batch file.\n`);
            return false;
        }
        entry.fn(args, context);
        return true;
    }

    function getCommandCompletions(prefix = "") {
        const lower = prefix.toLowerCase();
        return commandNames.filter(
            (name) => !HIDDEN_COMMAND_COMPLETIONS.has(name.toLowerCase()) &&
                name.toLowerCase().startsWith(lower)
        );
    }

    function isPathCommand(commandName = "") {
        return Boolean(commandLookup.get(commandName.toLowerCase())?.takesPath);
    }

    return {
        execute,
        getCommandCompletions,
        isPathCommand
    };
}
