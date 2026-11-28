// Set up fallback global error handling before enhanced module error handling loads
window.onerror = function (msg, url, lineNo, columnNo) {
	var text = String(msg || "Unknown error") + (url ? "\n\n" + url + ":" + lineNo + ":" + columnNo : "");
	if (typeof window.showErrorDialog === "function") {
		window.showErrorDialog({ title: "Paint", message: text });
	} else {
		window.console && window.console.error && window.console.error(text);
	}
	return false;
};

window.onunhandledrejection = function (event) {
	var reason = event && event.reason ? String(event.reason) : "Unhandled promise rejection";
	if (typeof window.showErrorDialog === "function") {
		window.showErrorDialog({ title: "Paint", message: reason });
	} else {
		window.console && window.console.error && window.console.error(reason);
	}
};
