"""Regression test for E-01/E-02/E-03/B-01 on the installed Windows application.

Requires pywinauto. Starts the executable with a private WebView2 profile and
opens a temporary copy of the QA book. Run with all writing windows closed.
"""
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from pywinauto import Desktop


def wait_until(check, seconds=8):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(.12)
    raise AssertionError("Timed out waiting for " + repr(check))


def test_workflow(exe, sandbox):
    fixture = Path(__file__).resolve().parents[1] / "qa" / "samples" / "星火旧梦"
    book = sandbox / "星火旧梦"
    shutil.copytree(fixture, book)
    source = book / "第一卷 山雨欲来" / "第二章 断桥夜话.md"
    material = book / "素材" / "设定稿.md"
    initial = source.read_bytes()
    original_material = material.read_bytes()
    env = dict(os.environ, WEBVIEW2_USER_DATA_FOLDER=str(sandbox / "WebView"))
    desktop = Desktop(backend="uia")

    def launch():
        proc = subprocess.Popen([str(exe)], env=env)
        win = desktop.window(process=proc.pid, title="墨间写作台")
        win.wait("visible", timeout=15)
        return proc, win

    proc, win = launch()
    def button(label):
        return win.child_window(title=label, control_type="Button")
    def rename(label, new):
        button(label).invoke()
        edit = win.child_window(title="新名称",control_type="Edit")
        edit.set_edit_text(new)
        button("保存名称").invoke()
        wait_until(lambda: button(new).exists(timeout=.2))
    try:
        picker=Desktop(backend="win32").window(process=proc.pid,title="选择作品文件夹",class_name="#32770")
        for _ in range(3):
            time.sleep(.4)
            button("选择作品文件夹").invoke()
            if picker.exists(timeout=2):
                break
        picker.wait("visible",timeout=5)
        picker=desktop.window(handle=picker.handle)
        field=picker.child_window(auto_id="1152",control_type="Edit")
        field.set_edit_text(str(book))
        assert field.get_value()==str(book)
        picker.child_window(auto_id="1",control_type="Button").invoke()
        time.sleep(.7)
        originals = ["序章 灰烬","第一卷 山雨欲来","第一章 灯火客栈","第二章 断桥夜话","第二卷 长夜将明","第三章 归人不归"]
        wait_until(lambda: button(originals[-1]).exists(timeout=.3))
        ordered = [b.element_info.name for b in win.descendants(control_type="Button") if b.element_info.name in originals]
        assert ordered == originals,ordered
        assert not (book/"墨间书稿").exists()
        folder_button = button(originals[1]).wrapper_object()
        folder_button.collapse()
        wait_until(lambda: not button(originals[2]).exists(timeout=.15))
        folder_button.expand()
        print("PASS E-01 volume order, collapse/expand, read-only discovery",flush=True)
        button("收起预览").invoke()
        wait_until(lambda:button("显示预览").exists(timeout=.2))
        button("当前行居中").toggle()
        assert button("当前行居中").get_toggle_state()==1

        rename("重命名卷："+originals[1], "第一卷 山雨")
        button(originals[3]).invoke()
        wait_until(lambda:any("断桥夜话" in e.window_text() for e in win.descendants(control_type="Edit")))
        rename("重命名章："+originals[3],"第二章 断桥")
        expected = initial.replace("第二章 断桥夜话".encode(),"第二章 断桥".encode(),1)
        assert source.read_bytes() == expected
        assert (book/"第一卷 山雨欲来"/"第一章 灯火客栈.md").read_bytes() == (fixture/"第一卷 山雨欲来"/"第一章 灯火客栈.md").read_bytes()
        print("PASS E-02/E-03 rename, jump, unchanged body bytes and sibling chapter",flush=True)
        win.close()
        proc.wait(timeout=12)
        proc,win=launch()
        wait_until(lambda:button("第二章 断桥").exists(timeout=.3))
        assert button("第一卷 山雨").exists()
        assert button("显示预览").exists() and button("当前行居中").get_toggle_state()==1
        button("显示预览").invoke()
        wait_until(lambda:button("收起预览").exists(timeout=.2))
        print("PASS installed preview and center controls persisted across chapters and restart",flush=True)
        edit=win.descendants(control_type="Edit")[0]
        edit.set_edit_text("续写已落盘")
        wait_until(lambda:"续写已落盘" in source.read_text(encoding="utf-8"))
        button("版本回看").invoke()
        wait_until(lambda:bool(win.descendants(title="历史版本正文",control_type="Edit")))
        assert material.read_bytes() == original_material
        print("PASS B-01 edit saved in original nested file, history available, material intact",flush=True)
        win.close()
        proc.wait(timeout=12)
        proc,win=launch()
        wait_until(lambda:button("第一卷 山雨").exists(timeout=.3))
        assert any("续写已落盘" in e.window_text() for e in win.descendants(control_type="Edit"))
        assert subprocess.run([str(exe)], env=env, timeout=8).returncode==0
        assert proc.poll() is None
        print("PASS reopen and single-instance launch",flush=True)
    except Exception:
        print("Window labels:",[(el.element_info.control_type,el.element_info.name[:100]) for el in win.descendants() if el.element_info.control_type in ("Text","Button","Window")][-65:],flush=True)
        raise
    finally:
        if proc.poll() is None:
            win.close()
            proc.wait(timeout=15)


if __name__=="__main__":
    exe=Path(os.environ["LOCALAPPDATA"])/"墨间写作台"/"mojian-studio.exe"
    with tempfile.TemporaryDirectory(prefix="mojian-volumes-",ignore_cleanup_errors=True) as folder:
        test_workflow(exe,Path(folder))
