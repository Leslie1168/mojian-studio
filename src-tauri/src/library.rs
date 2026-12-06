use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions}, io::Write, path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tempfile::NamedTempFile;
use std::io::{BufRead, BufReader};
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, String>;
const PAGES: &str = "墨间书稿";
const HISTORY: &str = ".mojian-history";

fn io<T>(value: std::io::Result<T>) -> Result<T> { value.map_err(|e| e.to_string()) }

fn root(folder: &str) -> Result<PathBuf> {
    let path = io(fs::canonicalize(folder))?;
    if !path.is_dir() { return Err("请选择作品文件夹".into()); }
    Ok(path)
}

fn child(base: &Path, rel: &str) -> Result<PathBuf> {
    if Path::new(rel).components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("无效的作品内路径".into());
    }
    let path = io(fs::canonicalize(base.join(rel)))?;
    if !path.starts_with(base) { return Err("路径超出作品文件夹".into()); }
    Ok(path)
}

fn directory(base: &Path, name: &str) -> Result<PathBuf> {
    let path = base.join(name);
    if !path.exists() {
        match fs::create_dir(&path) {
            Err(err) if err.kind() != std::io::ErrorKind::AlreadyExists => return Err(err.to_string()),
            _ => {}
        }
    }
    child(base, name)
}

fn pages(folder: &str) -> Result<PathBuf> { directory(&root(folder)?, PAGES) }

fn leaf(name: &str) -> Result<()> {
    if name.is_empty() || name.contains(['/', '\\', ':']) || !Path::new(name).extension().is_some_and(|ext|ext.eq_ignore_ascii_case("md")) ||
       Path::new(name).components().count() != 1 {
        return Err("无效的章节文件名".into());
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Document { name: String, text: String, revision: String }

fn document(name: &str, bytes: Vec<u8>) -> Result<Document> {
    let revision = format!("{:x}", Sha256::digest(&bytes));
    let text = String::from_utf8(bytes).map_err(|_| "章节需要使用 UTF-8 编码")?;
    Ok(Document { name: name.into(), text, revision })
}

// A colon cannot occur in a Windows file name. Unprefixed ids remain the
// original names relative to 墨间书稿, including in existing version histories.
const EXTERNAL: &str = ":/";
const VOLUME_LABELS: &str = ".mojian-volumes.json";

fn numbered(title: &str) -> Option<(char, u64)> {
    let value = title.strip_prefix('第')?;
    let idx = value.find(['卷', '章', '节', '回'])?;
    let digits = &value[..idx];
    let unit = value[idx..].chars().next()?;
    if digits.is_empty() { return None; }
    let (mut total, mut section, mut n) = (0u64, 0u64, 0u64);
    for c in digits.chars() {
        match c {
            '十' | '百' | '千' => {
                let multiple = match c { '十' => 10, '百' => 100, _ => 1000 };
                section = section.checked_add(n.max(1).checked_mul(multiple)?)?;
                n = 0;
            }
            '万' => { total = total.checked_add(section.checked_add(n)?.max(1).checked_mul(10000)?)?; section=0; n=0; }
            _ => {
                let digit = match c {
                    '〇' | '零' => 0, '一' => 1, '二' | '两' => 2, '三' => 3, '四' => 4, '五' => 5,
                    '六' => 6, '七' => 7, '八' => 8, '九' => 9,
                    '０'..='９' => c as u64 - '０' as u64,
                    _ => u64::from(c.to_digit(10)?),
                };
                n = n.checked_mul(10)?.checked_add(digit)?;
            }
        }
    }
    Some((unit,total.checked_add(section)?.checked_add(n)?))
}

fn title_order(title: &str) -> (u8, u64) {
    if ["序章","序言","楔子","前言"].iter().any(|s|title.starts_with(s)) { return (0,0); }
    if let Some((_,n))=numbered(title) { return (1,n); }
    if ["终章","尾声","后记"].iter().any(|s|title.starts_with(s)) { return (3,0); }
    (2,0)
}

fn workspace_chapter(name:&str) -> bool {
    let stem=Path::new(name).file_stem().and_then(|s|s.to_str()).unwrap_or("");
    leaf(name).is_ok() && title_order(stem).0 != 2
}

fn normal_parts(path:&str) -> Result<Vec<&str>> {
    let parts:Vec<_>=path.split('/').collect();
    if parts.iter().any(|s|s.is_empty() || s.starts_with('.') || s.contains(['\\',':']) || Path::new(s).components().any(|c|!matches!(c,Component::Normal(_)))) {
        return Err("无效的书稿路径".into());
    }
    Ok(parts)
}

fn source_key(key:&str) -> Result<(&str,bool)> {
    let external=key.starts_with(EXTERNAL);
    let rel=key.strip_prefix(EXTERNAL).unwrap_or(key);
    let parts=normal_parts(rel)?;
    leaf(parts.last().unwrap())?;
    if external && !(workspace_chapter(rel.split('/').last().unwrap()) && parts.len()==1 ||
        parts.len()>1 && numbered(parts[0]).is_some_and(|(kind,_)|kind=='卷')) {
        return Err("所选文件不属于作品正文".into());
    }
    Ok((rel,external))
}

fn chapter_path(base:&Path,key:&str) -> Result<PathBuf> {
    let (rel,external)=source_key(key)?;
    if external {child(base,rel)} else {child(&child(base,PAGES)?,rel)}
}

fn manuscript_directory(name:&str)->bool {
    !name.starts_with('.') && !matches!(name,"素材"|"导入"|"人物卡"|"参考资料")
}

fn scan(dir:&Path,prefix:&str,at_workspace_root:bool,out:&mut Vec<String>)->Result<()> {
    use std::os::windows::fs::MetadataExt;
    let mut items=io(fs::read_dir(dir))?.collect::<std::io::Result<Vec<_>>>().map_err(|e|e.to_string())?;
    items.sort_by_cached_key(|e|{
        let name=e.file_name().to_string_lossy().into_owned();
        (title_order(&name),name)
    });
    for entry in items {
        let name=entry.file_name().to_string_lossy().into_owned();
        if !manuscript_directory(&name) {continue;}
        let meta=io(entry.metadata())?;
        if meta.file_attributes() & 0x400 != 0 {continue;}
        let key=format!("{prefix}{name}");
        if meta.is_dir() {
            if !at_workspace_root || numbered(&name).is_some_and(|(kind,_)|kind=='卷'){
                scan(&entry.path(),&format!("{key}/"),false,out)?;
            }
        } else if meta.is_file() && leaf(&name).is_ok() && (!at_workspace_root || workspace_chapter(&name)) {
            out.push(key);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn chapters(folder: String) -> Result<Vec<String>> {
    let base=root(&folder)?;
    let mut names=Vec::new();
    scan(&base,EXTERNAL,true,&mut names)?;
    if base.join(PAGES).exists(){ scan(&child(&base,PAGES)?,"",false,&mut names)?; }
    Ok(names)
}

#[tauri::command]
pub fn volume_labels(folder:String) -> Result<BTreeMap<String,String>> {
    let base=root(&folder)?;
    if !base.join(VOLUME_LABELS).exists(){return Ok(BTreeMap::new());}
    serde_json::from_slice(&io(fs::read(child(&base,VOLUME_LABELS)?))?).map_err(|e|e.to_string())
}

#[tauri::command]
pub fn rename_volume(folder:String,volume:String,title:String,expected:String) -> Result<()> {
    let base=root(&folder)?;
    let title=title.trim();
    if title.is_empty() || title.chars().count()>120 {return Err("卷名需为 1 至 120 个字符".into());}
    let _guard=lock(&base)?;
    let prefix=format!("{volume}/");
    if !chapters(folder.clone())?.iter().any(|id|id.starts_with(&prefix)) {return Err("卷已移动，请重新打开作品".into());}
    let mut labels=volume_labels(folder)?;
    let current=labels.get(&volume).map(String::as_str).unwrap_or_else(||volume.rsplit('/').next().unwrap_or(""));
    if current!=expected {return Err("卷名已变动，请重新打开作品".into());}
    labels.insert(volume,title.into());
    let bytes=serde_json::to_vec_pretty(&labels).map_err(|e|e.to_string())?;
    staged(&base,&bytes)?.persist(base.join(VOLUME_LABELS)).map_err(|e|e.error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn chapter_titles(folder: String) -> Result<BTreeMap<String, String>> {
    let base = root(&folder)?;
    let mut titles = BTreeMap::new();
    for name in chapters(folder)? {
        let file = io(File::open(chapter_path(&base,&name)?))?;
        for line in BufReader::new(file).lines().take(80) {
            let line = io(line)?;
            let Some((prefix,title)) = line.trim_start_matches('\u{feff}').split_once(' ') else { continue };
            if ["#","##","###"].contains(&prefix) {
                titles.insert(name, format!("{prefix} {title}")); break;
            }
        }
    }
    Ok(titles)
}

#[tauri::command]
pub fn load_chapter(folder: String, name: String) -> Result<Document> {
    let path = chapter_path(&root(&folder)?, &name)?;
    document(&name, io(fs::read(path))?)
}

fn staged(parent: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut temp = io(NamedTempFile::new_in(parent))?;
    io(temp.write_all(bytes))?;
    io(temp.as_file().sync_all())?;
    Ok(temp)
}

fn lock(pages: &Path) -> Result<File> {
    let file = io(OpenOptions::new().read(true).write(true).create(true).truncate(false).open(pages.join(".write.lock")))?;
    file.try_lock().map_err(|_| "另一项保存正在进行，请稍后重试".to_owned())?;
    Ok(file)
}

#[tauri::command]
pub fn new_chapter(folder: String, title: String, text: String) -> Result<Document> {
    let names = import_chapters(folder, vec![ImportPart { title, text: text.clone() }])?;
    document(&names[0], text.into_bytes())
}

#[derive(serde::Deserialize)]
pub struct ImportPart { title: String, text: String }

fn filename(title: &str, sequence: u64) -> String {
    let slug: String = title.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).take(36).collect();
    let slug = slug.trim().trim_matches('.');
    format!("{sequence:06}-{}.md", if slug.is_empty() {"新章"} else {slug})
}

#[tauri::command]
pub fn import_chapters(folder: String, parts: Vec<ImportPart>) -> Result<Vec<String>> {
    if parts.is_empty() { return Err("没有可导入的正文".into()); }
    let dir = pages(&folder)?;
    let _guard = lock(&dir)?;
    let mut sequence = chapters(folder)?.iter().filter(|s| !s.contains('/')).filter_map(|s| s.split_once('-')?.0.trim().parse::<u64>().ok()).max().unwrap_or(0);
    let mut planned = Vec::new();
    for part in parts {
        sequence = sequence.checked_add(1).ok_or("章节序号超出范围")?;
        planned.push((filename(&part.title,sequence), staged(&dir,part.text.as_bytes())?));
    }
    let mut names = Vec::new();
    for (name,temp) in planned {
        if let Err(err) = temp.persist_noclobber(dir.join(&name)) {
            for n in &names { io(fs::remove_file(dir.join(n)))?; }
            return Err(err.error.to_string());
        }
        names.push(name);
    }
    Ok(names)
}

#[tauri::command]
pub fn save_chapter(folder: String, name: String, revision: String, text: String) -> Result<String> {
    let base=root(&folder)?;
    let path=chapter_path(&base,&name)?;
    let dir=path.parent().ok_or("章节目录不存在")?;
    let _guard=lock(dir)?;
    let old = io(fs::read(&path))?;
    let hash = format!("{:x}", Sha256::digest(&old));
    if old == text.as_bytes() { return Ok(hash); }
    if hash != revision { return Err("磁盘上的章节已被修改。请将当前稿另存为新章，再查看原章。".into()); }
    let history = history_dir(&folder, &name, true)?.ok_or("历史目录不可用")?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs();
    let snapshot = history.join(format!("{:012}.md", stamp / 60));
    if !snapshot.exists() {
        staged(&history, &old)?.persist_noclobber(snapshot).map_err(|e| e.error.to_string())?;
    }
    staged(&dir, text.as_bytes())?.persist(path).map_err(|e| e.error.to_string())?;
    Ok(format!("{:x}", Sha256::digest(text.as_bytes())))
}

fn history_dir(folder:&str,name:&str,create:bool)->Result<Option<PathBuf>> {
    let (rel,external)=source_key(name)?;
    let mut path=root(folder)?;
    let mut parts=vec![HISTORY];
    if external {parts.push(".workspace");}
    parts.extend(rel.split('/'));
    for part in parts {
        if !create && !path.join(part).exists(){return Ok(None);}
        path=if create {directory(&path,part)?} else {child(&path,part)?};
    }
    Ok(Some(path))
}

#[tauri::command]
pub fn versions(folder: String, name: String) -> Result<Vec<String>> {
    let Some(path)=history_dir(&folder,&name,false)? else {return Ok(vec![]);};
    let mut names: Vec<_> = io(fs::read_dir(path))?.filter_map(|r|r.ok())
        .map(|e|e.file_name().to_string_lossy().into_owned()).filter(|s|s.ends_with(".md")).collect();
    names.sort_by(|a,b|b.cmp(a)); Ok(names)
}

#[tauri::command]
pub fn read_version(folder: String, name: String, version: String) -> Result<String> {
    leaf(&version)?;
    io(fs::read_to_string(child(&history_dir(&folder,&name,false)?.ok_or("未找到历史版本")?, &version)?))
}

#[derive(Serialize)]
pub struct Entry { name: String, path: String, kind: &'static str }

#[tauri::command]
pub fn list_materials(folder: String, path: String) -> Result<Vec<Entry>> {
    let base = root(&folder)?;
    let dir = if path.is_empty() { base.clone() } else { child(&base, &path)? };
    let mut entries = Vec::new();
    for item in io(fs::read_dir(dir))? {
        let item = io(item)?; let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || (path.is_empty() && (name == PAGES || workspace_chapter(&name) || numbered(&name).is_some_and(|(kind,_)|kind=='卷'))) { continue; }
        let ty = io(item.file_type())?;
        if !ty.is_dir() && !ty.is_file() { continue; }
        if !ty.is_dir() && !["txt","md","markdown","docx","pdf"].contains(&name.rsplit('.').next().unwrap_or("").to_lowercase().as_str()) { continue; }
        let rel = if path.is_empty() {name.clone()} else {format!("{path}/{name}")};
        entries.push(Entry {name, path:rel, kind: if ty.is_dir() {"directory"} else {"file"}});
    }
    entries.sort_by(|a,b|a.kind.cmp(b.kind).then(a.name.cmp(&b.name))); Ok(entries)
}

#[tauri::command]
pub async fn read_material(folder: String, path: String) -> Result<tauri::ipc::Response> {
    let bytes = io(fs::read(child(&root(&folder)?, &path)?))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn import_text(path: String) -> Result<tauri::ipc::Response> {
    Ok(tauri::ipc::Response::new(io(fs::read(path))?))
}

#[tauri::command]
pub fn export_text(path: String, text: String) -> Result<()> {
    let path = PathBuf::from(path);
    if !path.extension().is_some_and(|e|e.eq_ignore_ascii_case("txt")) { return Err("请选择 .txt 文件名".into()); }
    let dir = path.parent().ok_or("无效的导出路径")?;
    staged(dir, text.as_bytes())?.persist(&path).map_err(|e| e.error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn copy_tree(src: &Path, dest: &Path) {
        fs::create_dir_all(dest).unwrap();
        for entry in fs::read_dir(src).unwrap() {
            let entry = entry.unwrap();
            let target = dest.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_tree(&entry.path(), &target);
            } else { fs::copy(entry.path(), target).unwrap(); }
        }
    }

    #[test]
    fn opens_sample_in_place_and_preserves_history_across_volume_rename() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let folder = base.to_string_lossy().into_owned();
        copy_tree(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../qa/samples/星火旧梦"), base);
        let ids = chapters(folder.clone()).unwrap();
        assert_eq!(ids, [
            ":/序章 灰烬.md", ":/第一卷 山雨欲来/第一章 灯火客栈.md",
            ":/第一卷 山雨欲来/第二章 断桥夜话.md", ":/第二卷 长夜将明/第三章 归人不归.md",
        ]);
        assert!(!base.join(PAGES).exists());
        let doc = load_chapter(folder.clone(), ids[2].clone()).unwrap();
        let updated=doc.text.replacen("第二章 断桥夜话","第二章 断桥",1);
        save_chapter(folder.clone(), doc.name.clone(), doc.revision.clone(), updated.clone()).unwrap();
        assert!(save_chapter(folder.clone(),doc.name.clone(),doc.revision,"冲突".into()).is_err());
        rename_volume(folder.clone(),":/第一卷 山雨欲来".into(),"第一卷 山雨".into(),"第一卷 山雨欲来".into()).unwrap();
        assert_eq!(volume_labels(folder.clone()).unwrap()[":/第一卷 山雨欲来"],"第一卷 山雨");
        assert_eq!(chapters(folder.clone()).unwrap(),ids);
        assert_eq!(load_chapter(folder.clone(),ids[2].clone()).unwrap().text,updated);
        let versions=versions(folder.clone(),doc.name.clone()).unwrap();
        assert_eq!(read_version(folder.clone(),doc.name,versions[0].clone()).unwrap(),doc.text);
        assert!(load_chapter(folder.clone(),":/素材/设定稿.md".into()).is_err());
        assert!(load_chapter(folder.clone(),":/第一卷 山雨欲来/../素材/设定稿.md".into()).is_err());
        let legacy = new_chapter(folder.clone(),"附录".into(),"末尾".into()).unwrap();
        assert_eq!(legacy.name,"000001-附录.md");
        assert_eq!(chapters(folder.clone()).unwrap().last(),Some(&legacy.name));
        assert_eq!(load_chapter(folder,legacy.name).unwrap().text,"末尾");
    }
}
