export const HOME_URL = "https://sla-king.github.io/home";
export const HOME_PAGE_SRC = "home.html";
export const BRONNIE_URL = "https://bronnieware.com/blog/regrets-of-the-dying";
export const BRONNIE_PAGE_SRC = "pages/regrets-of-the-dying.html";

const WEB_URL_PATTERN = /^(?:https?:\/\/)?sla-king\.github\.io(?:\/home(?:\.html|\/)?|\/)?(?:[?#].*)?$/i;
const BRONNIE_URL_PATTERN = /^(?:https?:\/\/)?(?:www\.)?bronnieware\.com\/blog\/regrets-of-the-dying\/?(?:[?#].*)?$/i;

export function resolveWebTarget(input) {
    if (WEB_URL_PATTERN.test(input)) {
        return { url: HOME_URL, frameSrc: HOME_PAGE_SRC };
    }
    if (BRONNIE_URL_PATTERN.test(input)) {
        return { url: BRONNIE_URL, frameSrc: BRONNIE_PAGE_SRC };
    }
    return null;
}

export function isWebUrl(input) {
    return Boolean(resolveWebTarget(input));
}
