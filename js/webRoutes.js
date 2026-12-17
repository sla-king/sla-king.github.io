export const HOME_URL = "https://sla-king.github.io/home";
export const HOME_PAGE_SRC = "home.html";
export const BRONNIE_URL = "https://bronnieware.com/blog/regrets-of-the-dying";
export const BRONNIE_PAGE_SRC = "pages/regrets-of-the-dying.html";
export const TERMINAL2SHELL_URL = "https://terminal2shell.com";
export const TERMINAL2SHELL_PAGE_SRC = "pages/terminal2shell.html";

const WEB_ROUTES = [
    {
        pattern: /^(?:https?:\/\/)?sla-king\.github\.io(?:\/home(?:\.html|\/)?|\/)?(?:[?#].*)?$/i,
        url: HOME_URL,
        frameSrc: HOME_PAGE_SRC
    },
    {
        pattern: /^(?:https?:\/\/)?(?:www\.)?bronnieware\.com\/blog\/regrets-of-the-dying\/?(?:[?#].*)?$/i,
        url: BRONNIE_URL,
        frameSrc: BRONNIE_PAGE_SRC
    },
    {
        pattern: /^(?:https?:\/\/)?(?:www\.)?terminal2shell\.com\/?(?:[?#].*)?$/i,
        url: TERMINAL2SHELL_URL,
        frameSrc: TERMINAL2SHELL_PAGE_SRC
    }
];

export function resolveWebTarget(input) {
    const match = WEB_ROUTES.find((route) => route.pattern.test(input));
    return match ? { url: match.url, frameSrc: match.frameSrc } : null;
}

export function isWebUrl(input) {
    return Boolean(resolveWebTarget(input));
}
