// @ts-check
/* global tool_transparent_mode:writable */
/* global $canvas_area, $colorbox, $status_area, $toolbox, localize, magnification, main_canvas, MENU_DIVIDER, redos, selection, show_grid, show_thumbnail, undos */
import { show_edit_colors_window } from "./edit-colors.js";
import {
	are_you_sure,
	choose_file_to_paste,
	clear,
	delete_selection,
	edit_copy,
	edit_cut,
	edit_paste,
	file_new,
	file_open,
	file_print,
	file_save,
	file_save_as,
	image_attributes,
	image_flip_and_rotate,
	image_invert_colors,
	image_stretch_and_skew,
	redo,
	save_selection_to_file,
	select_all,
	set_magnification,
	show_about_paint,
	show_custom_zoom_window,
	toggle_grid,
	toggle_thumbnail,
	undo,
	view_bitmap
} from "./functions.js";
import { $G } from "./helpers.js";

/** @type {OSGUITopLevelMenus} */
const menus = {
	[localize("&File")]: [
		{
			label: localize("&New"),
			shortcutLabel: "Ctrl+N",
			action: () => { file_new(); },
			description: localize("Creates a new document.")
		},
		{
			label: localize("&Open..."),
			shortcutLabel: "Ctrl+O",
			action: () => { file_open(); },
			description: localize("Opens an existing document.")
		},
		{
			label: localize("&Save"),
			shortcutLabel: "Ctrl+S",
			action: () => { file_save(); },
			description: localize("Saves the active document.")
		},
		{
			label: localize("Save &As..."),
			action: () => { file_save_as(); },
			description: localize("Saves the active document with a new name.")
		},
		MENU_DIVIDER,
		{
			label: localize("From Scanner or Camera..."),
			enabled: false
		},
		MENU_DIVIDER,
		{
			label: localize("Print Pre&view"),
			action: () => { file_print(); },
			description: localize("Prints the active document and sets printing options.")
		},
		{
			label: localize("Page Se&tup..."),
			action: () => { file_print(); },
			description: localize("Prints the active document and sets printing options.")
		},
		{
			label: localize("&Print..."),
			shortcutLabel: "Ctrl+P",
			action: () => { file_print(); },
			description: localize("Prints the active document and sets printing options.")
		},
		MENU_DIVIDER,
		{
			label: localize("Sen&d..."),
			enabled: false
		},
		MENU_DIVIDER,
		{
			label: localize("Set As Background (&Tiled)"),
			enabled: false
		},
		{
			label: localize("Set As Background (&Centered)"),
			enabled: false
		},
		MENU_DIVIDER,
		{
			label: localize("Recent File"),
			enabled: false
		},
		MENU_DIVIDER,
		{
			label: localize("E&xit"),
			shortcutLabel: "Alt+F4",
			action: () => {
				are_you_sure(() => {
					window.close();
				});
			},
			description: localize("Quits Paint.")
		}
	],
	[localize("&Edit")]: [
		{
			label: localize("&Undo"),
			shortcutLabel: "Ctrl+Z",
			enabled: () => undos.length >= 1,
			action: () => { undo(); },
			description: localize("Undoes the last action.")
		},
		{
			label: localize("&Repeat"),
			shortcutLabel: "Ctrl+Y",
			enabled: () => redos.length >= 1,
			action: () => { redo(); },
			description: localize("Redoes the previously undone action.")
		},
		MENU_DIVIDER,
		{
			label: localize("Cu&t"),
			shortcutLabel: "Ctrl+X",
			enabled: () => Boolean(selection),
			handleShortcut: true,
			action: () => { edit_cut(true); },
			description: localize("Cuts the selection and puts it on the Clipboard.")
		},
		{
			label: localize("&Copy"),
			shortcutLabel: "Ctrl+C",
			enabled: () => Boolean(selection),
			handleShortcut: true,
			action: () => { edit_copy(true); },
			description: localize("Copies the selection and puts it on the Clipboard.")
		},
		{
			label: localize("&Paste"),
			shortcutLabel: "Ctrl+V",
			handleShortcut: true,
			action: () => { edit_paste(true); },
			description: localize("Inserts the contents of the Clipboard.")
		},
		{
			label: localize("C&lear Selection"),
			shortcutLabel: "Del",
			enabled: () => Boolean(selection),
			action: () => { delete_selection(); },
			description: localize("Deletes the selection.")
		},
		{
			label: localize("Select &All"),
			shortcutLabel: "Ctrl+A",
			action: () => { select_all(); },
			description: localize("Selects everything.")
		},
		MENU_DIVIDER,
		{
			label: localize("C&opy To..."),
			enabled: () => Boolean(selection),
			action: () => { save_selection_to_file(); },
			description: localize("Copies the selection to a file.")
		},
		{
			label: localize("Paste &From..."),
			action: () => { choose_file_to_paste(); },
			description: localize("Pastes a file into the selection.")
		}
	],
	[localize("&View")]: [
		{
			label: localize("&Tool Box"),
			shortcutLabel: "Ctrl+T",
			checkbox: {
				toggle: () => { $toolbox.toggle(); },
				check: () => $toolbox.is(":visible")
			},
			description: localize("Shows or hides the tool box.")
		},
		{
			label: localize("&Color Box"),
			shortcutLabel: "Ctrl+L",
			checkbox: {
				toggle: () => { $colorbox.toggle(); },
				check: () => $colorbox.is(":visible")
			},
			description: localize("Shows or hides the color box.")
		},
		{
			label: localize("&Status Bar"),
			checkbox: {
				toggle: () => { $status_area.toggle(); },
				check: () => $status_area.is(":visible")
			},
			description: localize("Shows or hides the status bar.")
		},
		{
			label: localize("T&ext Toolbar"),
			enabled: false,
			checkbox: {
				toggle: () => {},
				check: () => false
			},
			description: localize("Shows or hides the text toolbar.")
		},
		MENU_DIVIDER,
		{
			label: localize("&Zoom"),
			submenu: [
				{
					label: localize("&Normal Size"),
					shortcutLabel: "Ctrl+PgUp",
					enabled: () => magnification !== 1,
					action: () => { set_magnification(1); },
					description: localize("Zooms the picture to 100%.")
				},
				{
					label: localize("&Large Size"),
					shortcutLabel: "Ctrl+PgDn",
					enabled: () => magnification !== 4,
					action: () => { set_magnification(4); },
					description: localize("Zooms the picture to 400%.")
				},
				{
					label: localize("Zoom To &Window"),
					action: () => {
						const rect = $canvas_area[0].getBoundingClientRect();
						const margin = 30;
						const mag = Math.floor(100 * Math.min(
							(rect.width - margin) / main_canvas.width,
							(rect.height - margin) / main_canvas.height
						)) / 100;
						set_magnification(mag);
					},
					description: localize("Zooms the picture to fit within the view.")
				},
				{
					label: localize("C&ustom..."),
					action: () => { show_custom_zoom_window(); },
					description: localize("Zooms the picture.")
				},
				MENU_DIVIDER,
				{
					label: localize("Show &Grid"),
					shortcutLabel: "Ctrl+G",
					enabled: () => magnification >= 4,
					checkbox: {
						toggle: () => { toggle_grid(); },
						check: () => show_grid
					},
					description: localize("Shows or hides the grid.")
				},
				{
					label: localize("Show T&humbnail"),
					checkbox: {
						toggle: () => { toggle_thumbnail(); },
						check: () => show_thumbnail
					},
					description: localize("Shows or hides the thumbnail view of the picture.")
				}
			]
		},
		{
			label: localize("&View Bitmap"),
			shortcutLabel: "Ctrl+F",
			action: () => { view_bitmap(); },
			description: localize("Displays the entire picture.")
		}
	],
	[localize("&Image")]: [
		{
			label: localize("&Flip/Rotate..."),
			shortcutLabel: "Ctrl+R",
			action: () => { image_flip_and_rotate(); },
			description: localize("Flips or rotates the picture or a selection.")
		},
		{
			label: localize("&Stretch/Skew..."),
			shortcutLabel: "Ctrl+W",
			action: () => { image_stretch_and_skew(); },
			description: localize("Stretches or skews the picture or a selection.")
		},
		{
			label: localize("&Invert Colors"),
			shortcutLabel: "Ctrl+I",
			action: () => { image_invert_colors(); },
			description: localize("Inverts the colors of the picture or a selection.")
		},
		{
			label: localize("&Attributes..."),
			shortcutLabel: "Ctrl+E",
			action: () => { image_attributes(); },
			description: localize("Changes the attributes of the picture.")
		},
		{
			label: localize("&Clear Image"),
			shortcutLabel: "Ctrl+Shft+N",
			enabled: () => !selection,
			action: () => { if (!selection) clear(); },
			description: localize("Clears the picture.")
		},
		{
			label: localize("&Draw Opaque"),
			checkbox: {
				toggle: () => {
					tool_transparent_mode = !tool_transparent_mode;
					$G.trigger("option-changed");
				},
				check: () => !tool_transparent_mode
			},
			description: localize("Makes the current selection either opaque or transparent.")
		}
	],
	[localize("&Colors")]: [
		{
			label: localize("&Edit Colors..."),
			action: () => { show_edit_colors_window(); },
			description: localize("Creates a new color.")
		}
	],
	[localize("&Help")]: [
		{
			label: localize("&Help Topics"),
			enabled: false
		},
		MENU_DIVIDER,
		{
			label: localize("&About Paint"),
			action: () => { show_about_paint(); },
			description: localize("Displays information about this application.")
		}
	]
};

export { menus };
