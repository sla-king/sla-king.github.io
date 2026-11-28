// @ts-check
const default_theme = "classic.css";
const href_for = (theme) => `styles/themes/${theme}`;

const theme_link = document.createElement("link");
theme_link.rel = "stylesheet";
theme_link.type = "text/css";
theme_link.href = href_for(default_theme);
theme_link.id = "theme-link";
document.head.appendChild(theme_link);

const get_theme = () => default_theme;
const set_theme = () => {};

window.get_theme = get_theme;
window.set_theme = set_theme;
export { get_theme, set_theme };
