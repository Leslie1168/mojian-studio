#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod library;
use library::*;
use tauri::Manager;
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![chapters, volume_labels, rename_volume, chapter_titles, load_chapter, new_chapter, import_chapters, save_chapter, versions, read_version, list_materials, read_material, import_text, export_text])
        .run(tauri::generate_context!()).expect("启动失败");
}
