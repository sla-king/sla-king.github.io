import { getOpenTaskbarWindowCount, isTaskbarWindowOpen } from './windowManager.js';
import { showErrorDialog } from './DialogManager.js';

export const MAX_OPEN_WINDOWS = 12;
const WINDOW_LIMIT_MESSAGE =
    "Not enough resources to open another window. Please close some windows and try again.";

// Manages app definitions, live instances, and lifecycle
const definitions = new Map();
const instancesByApp = new Map();
const instanceKeys = new WeakMap();

function requiredDefinition(appId) {
    const definition = definitions.get(appId);
    if (!definition) {
        throw new Error(`AppHost: no definition registered for "${appId}".`);
    }
    return definition;
}

function storeFor(appId) {
    let store = instancesByApp.get(appId);
    if (!store) {
        store = new Map();
        instancesByApp.set(appId, store);
    }
    return store;
}

// Higher scores win so exact matches can outrank fallbacks
function matchScore(definition, instance, input) {
    if (definition.match) {
        return Number(definition.match(input, instance)) || 0;
    }
    if (definition.key) {
        return definition.key(input) === instanceKeys.get(instance) ? 1 : 0;
    }
    return 1;
}

function findInstance(definition, store, input) {
    let best = null;
    let bestScore = 0;
    for (const instance of store.values()) {
        const score = matchScore(definition, instance, input);
        if (score > bestScore) {
            best = instance;
            bestScore = score;
        }
    }
    return best;
}

function cascadeOffset(instances) {
    let nonMaximized = 0;
    for (const instance of instances) {
        if (!instance.isMaximized()) {
            nonMaximized++;
        }
    }
    return (nonMaximized % 5) * 24;
}

export function define(definition) {
    if (!definition || !definition.id) {
        throw new Error("AppHost: a definition needs an id.");
    }
    if (typeof definition.create !== "function") {
        throw new Error(`AppHost: definition "${definition.id}" needs a create function.`);
    }
    if (definition.closeBehavior !== "hide" && definition.closeBehavior !== "destroy") {
        throw new Error(
            `AppHost: definition "${definition.id}" needs closeBehavior "hide" or "destroy".`
        );
    }
    definitions.set(definition.id, definition);
    storeFor(definition.id);
    return definition;
}

export function open(appId, input = {}) {
    const definition = requiredDefinition(appId);
    const store = storeFor(appId);
    const existing = findInstance(definition, store, input);
    const isAlreadyOpen = Boolean(existing && isTaskbarWindowOpen(existing.id));

    if (!isAlreadyOpen && getOpenTaskbarWindowCount() >= MAX_OPEN_WINDOWS) {
        showErrorDialog({
            title: "Windows",
            message: WINDOW_LIMIT_MESSAGE
        });
        return null;
    }

    if (existing) {
        definition.activate?.(existing, input, { isNew: false });
        existing.open();
        return existing;
    }

    const live = [...store.values()];
    const instance = definition.create();
    if (definition.closeBehavior === "destroy") {
        instance.onClosed = () => {
            store.delete(instance.id);
            instanceKeys.delete(instance);
            instance.destroy();
        };
    }

    try {
        store.set(instance.id, instance);
        definition.activate?.(instance, input, { isNew: true });
        if (definition.key) {
            instanceKeys.set(instance, definition.key(input));
        }
        const offset = instance.isMaximized() ? 0 : cascadeOffset(live);
        instance.open({ cascadeOffset: offset });
    } catch (error) {
        store.delete(instance.id);
        instanceKeys.delete(instance);
        instance.destroy?.();
        throw error;
    }
    return instance;
}

export function close(appId, instanceOrId) {
    const definition = requiredDefinition(appId);
    const id = typeof instanceOrId === "string" ? instanceOrId : instanceOrId?.id;
    const instance = storeFor(definition.id).get(id);
    if (!instance) return false;
    instance.close();
    return true;
}

export function instances(appId) {
    return [...storeFor(requiredDefinition(appId).id).values()];
}

export function resetAllSessions() {
    for (const [appId, definition] of definitions) {
        if (!definition.onSessionReset) continue;
        for (const instance of storeFor(appId).values()) {
            definition.onSessionReset(instance);
        }
    }
}
