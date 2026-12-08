(function () {
  'use strict';

  const NOTE_TEXT_KEY = 'cfa_scratchpad_text';
  const SKETCH_DATA_KEY = 'cfa_scratchpad_sketch';
  const PROBLEM_NAME_KEY = 'cfa_scratchpad_problem_name';
  const CUSTOM_NAME_KEY = 'cfa_scratchpad_custom_name_flag';
  const THEME_STORAGE_KEY = 'cfa_sidepanel_theme';

  const DOT_SPACING_PX = 9;
  const DOT_RADIUS_PX = 1.65;
  const EXPORT_CROP_PADDING_PX = 24;

  let saveTimer = null;
  let sketchCanvas = null;
  let sketchCtx = null;
  let isMouseDrawing = false;
  let isShiftDrawing = false;
  let isPointerInsideCanvas = false;
  let lastCanvasPoint = null;
  let lastStrokePoint = null;
  let distSinceLastDot = 0;

  let activeColor = 'auto';
  let activeStyle = 'solid'; // 'solid' | 'dotted'
  let isEraser = false;
  let undoStack = [];
  let savedSketchUrl = '';
  let hasCustomName = false;
  let lastDetectedUrl = '';

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    sketchCanvas = document.getElementById('sp_sketch_canvas');
    sketchCtx = sketchCanvas ? sketchCanvas.getContext('2d') : null;

    bindTabs();
    bindHeaderControls();
    bindNoteControls();
    bindSketchControls();
    bindKeyboardShortcuts();
    bindBrowserTabListeners();
    loadSavedState();
  }

  function loadSavedState() {
    chrome.storage.local.get(
      [NOTE_TEXT_KEY, SKETCH_DATA_KEY, PROBLEM_NAME_KEY, CUSTOM_NAME_KEY, THEME_STORAGE_KEY],
      function (items) {
        const text = items && typeof items[NOTE_TEXT_KEY] === 'string' ? items[NOTE_TEXT_KEY] : '';
        const problemName = items && typeof items[PROBLEM_NAME_KEY] === 'string' ? items[PROBLEM_NAME_KEY] : '';
        hasCustomName = Boolean(items && items[CUSTOM_NAME_KEY]);
        savedSketchUrl = items && typeof items[SKETCH_DATA_KEY] === 'string' ? items[SKETCH_DATA_KEY] : '';
        const theme = items && items[THEME_STORAGE_KEY] === 'light' ? 'light' : 'dark';

        document.getElementById('sp_note_textarea').value = text;
        document.getElementById('sp_problem_name_input').value = problemName;
        applyTheme(theme);

        if (savedSketchUrl && sketchCtx && sketchCanvas) {
          sketchCtx.clearRect(0, 0, sketchCanvas.width, sketchCanvas.height);
          drawDataUrlOnCanvas(savedSketchUrl);
        }
        setSaveStatus('Saved');
        detectActiveTabFolderName(false);
      }
    );
  }

  function applyTheme(theme) {
    const isLight = theme === 'light';
    document.body.classList.toggle('cfa-theme-light', isLight);
    document.body.classList.toggle('cfa-theme-dark', !isLight);
    const themeBtn = document.getElementById('sp_theme_btn');
    if (themeBtn) {
      themeBtn.textContent = isLight ? 'Dark' : 'Light';
    }
  }

  function setSaveStatus(text) {
    const el = document.getElementById('sp_save_status');
    if (el) {
      el.textContent = text;
    }
  }

  function bindHeaderControls() {
    document.getElementById('sp_new_problem_btn').addEventListener('click', resetForNewProblem);

    document.getElementById('sp_profile_btn').addEventListener('click', function () {
      chrome.tabs.create({ url: 'https://codeforces.com/profile' });
    });

    document.getElementById('sp_theme_btn').addEventListener('click', function () {
      const nextTheme = document.body.classList.contains('cfa-theme-light') ? 'dark' : 'light';
      applyTheme(nextTheme);
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: nextTheme });
    });

    const nameInput = document.getElementById('sp_problem_name_input');
    nameInput.addEventListener('input', function () {
      const val = nameInput.value;
      hasCustomName = Boolean(val.trim());
      chrome.storage.local.set({
        [PROBLEM_NAME_KEY]: val,
        [CUSTOM_NAME_KEY]: hasCustomName,
      });
    });

    document.getElementById('sp_auto_name_btn').addEventListener('click', function () {
      hasCustomName = false;
      chrome.storage.local.set({ [CUSTOM_NAME_KEY]: false });
      detectActiveTabFolderName(true);
    });

    document.getElementById('sp_save_folder_btn').addEventListener('click', exportZipBundle);
  }

  function resetForNewProblem() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    stopShiftStroke();
    isMouseDrawing = false;

    document.getElementById('sp_note_textarea').value = '';
    if (sketchCtx && sketchCanvas) {
      sketchCtx.clearRect(0, 0, sketchCanvas.width, sketchCanvas.height);
    }
    const wrap = document.getElementById('sp_canvas_wrap');
    if (wrap) {
      wrap.scrollTop = 0;
      wrap.scrollLeft = 0;
    }

    undoStack = [];
    savedSketchUrl = '';
    hasCustomName = false;

    chrome.storage.local.set(
      {
        [NOTE_TEXT_KEY]: '',
        [SKETCH_DATA_KEY]: '',
        [CUSTOM_NAME_KEY]: false,
      },
      function () {
        setSaveStatus('Cleared & ready');
      }
    );
    detectActiveTabFolderName(true);
  }

  function bindBrowserTabListeners() {
    if (!chrome.tabs) {
      return;
    }
    chrome.tabs.onActivated.addListener(function () {
      detectActiveTabFolderName(false);
    });
    chrome.tabs.onUpdated.addListener(function (_tabId, changeInfo, tab) {
      if (tab && tab.active && (changeInfo.url || changeInfo.title || changeInfo.status === 'complete')) {
        applyDetectedTabName(tab, false);
      }
    });
  }

  function detectActiveTabFolderName(forceOverwrite) {
    if (!chrome.tabs || !chrome.tabs.query) {
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      const tab = tabs && tabs[0];
      if (tab) {
        applyDetectedTabName(tab, forceOverwrite);
      }
    });
  }

  function applyDetectedTabName(tab, forceOverwrite) {
    const tabUrl = tab.url || '';
    const urlChanged = tabUrl !== lastDetectedUrl;
    lastDetectedUrl = tabUrl;

    if (!forceOverwrite && hasCustomName && !urlChanged) {
      return;
    }

    const detected = window.CFScratchpadUtils.detectProblemFolderName(tabUrl, tab.title || '', new Date());
    const nameInput = document.getElementById('sp_problem_name_input');
    if (nameInput && detected) {
      nameInput.value = detected;
      hasCustomName = false;
      chrome.storage.local.set({
        [PROBLEM_NAME_KEY]: detected,
        [CUSTOM_NAME_KEY]: false,
      });
    }
  }

  function bindTabs() {
    document.querySelectorAll('.sp-tab').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        const target = tabBtn.getAttribute('data-tab');
        document.querySelectorAll('.sp-tab').forEach(function (btn) {
          btn.classList.toggle('sp-tab-active', btn.getAttribute('data-tab') === target);
        });
        document.querySelectorAll('.sp-panel').forEach(function (panel) {
          panel.classList.toggle('sp-panel-active', panel.id === `sp_panel_${target}`);
        });
        if (target !== 'sketch') {
          stopShiftStroke();
        }
      });
    });
  }

  function isSketchTabActive() {
    const panel = document.getElementById('sp_panel_sketch');
    return Boolean(panel && panel.classList.contains('sp-panel-active'));
  }

  function bindNoteControls() {
    const textarea = document.getElementById('sp_note_textarea');
    textarea.addEventListener('input', function () {
      setSaveStatus('Saving...');
      if (saveTimer) {
        clearTimeout(saveTimer);
      }
      saveTimer = setTimeout(function () {
        chrome.storage.local.set({ [NOTE_TEXT_KEY]: textarea.value }, function () {
          setSaveStatus('Saved');
        });
      }, 250);
    });

    document.getElementById('sp_clear_notes_btn').addEventListener('click', function () {
      if (saveTimer) {
        clearTimeout(saveTimer);
      }
      textarea.value = '';
      chrome.storage.local.set({ [NOTE_TEXT_KEY]: '' }, function () {
        setSaveStatus('Saved');
      });
    });
  }

  function bindKeyboardShortcuts() {
    window.addEventListener('keydown', function (evt) {
      if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 's') {
        evt.preventDefault();
        exportZipBundle();
        return;
      }

      if (!isSketchTabActive()) {
        return;
      }

      if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'z') {
        const activeTag = document.activeElement && document.activeElement.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          evt.preventDefault();
          undoLastStroke();
          return;
        }
      }

      if (evt.key === 'Shift') {
        const activeTag = document.activeElement && document.activeElement.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
          return;
        }
        setShiftIndicator(true);
        if (!evt.repeat && isPointerInsideCanvas && lastCanvasPoint && !isShiftDrawing && !isMouseDrawing) {
          startShiftStroke(lastCanvasPoint);
        }
      }
    });

    window.addEventListener('keyup', function (evt) {
      if (evt.key === 'Shift') {
        setShiftIndicator(false);
        stopShiftStroke();
      }
    });

    window.addEventListener('blur', function () {
      setShiftIndicator(false);
      stopShiftStroke();
      if (isMouseDrawing) {
        isMouseDrawing = false;
        if (sketchCtx) {
          sketchCtx.globalCompositeOperation = 'source-over';
        }
        persistSketch(sketchCanvas.toDataURL('image/png'));
      }
    });
  }

  function setShiftIndicator(active) {
    const hint = document.getElementById('sp_shift_hint');
    if (hint) {
      hint.classList.toggle('sp-shift-active', Boolean(active));
    }
  }

  function bindSketchControls() {
    document.querySelectorAll('.sp-color-dot').forEach(function (dot) {
      dot.addEventListener('click', function () {
        isEraser = false;
        document.getElementById('sp_eraser_btn').classList.remove('sp-btn-active');
        document.querySelectorAll('.sp-color-dot').forEach((d) => d.classList.remove('sp-color-active'));
        dot.classList.add('sp-color-active');
        activeColor = dot.getAttribute('data-color') || 'auto';
        activeStyle = dot.getAttribute('data-style') || 'solid';
      });
    });

    document.getElementById('sp_eraser_btn').addEventListener('click', function () {
      isEraser = !isEraser;
      this.classList.toggle('sp-btn-active', isEraser);
    });

    document.getElementById('sp_undo_btn').addEventListener('click', undoLastStroke);

    document.getElementById('sp_clear_sketch_btn').addEventListener('click', function () {
      if (!sketchCtx || !sketchCanvas) {
        return;
      }
      pushUndoSnapshot();
      sketchCtx.clearRect(0, 0, sketchCanvas.width, sketchCanvas.height);
      persistSketch('');
    });

    if (sketchCanvas) {
      sketchCanvas.addEventListener('pointerenter', function (evt) {
        isPointerInsideCanvas = true;
        lastCanvasPoint = getCanvasCoords(evt);
        if (evt.shiftKey && !isShiftDrawing && !isMouseDrawing) {
          setShiftIndicator(true);
          startShiftStroke(lastCanvasPoint);
        }
      });

      sketchCanvas.addEventListener('pointerleave', function () {
        isPointerInsideCanvas = false;
        stopShiftStroke();
      });

      sketchCanvas.addEventListener('pointerdown', onPointerDown);
      sketchCanvas.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    }
  }

  function undoLastStroke() {
    if (!sketchCtx || !sketchCanvas || undoStack.length === 0) {
      return;
    }
    const prevUrl = undoStack.pop();
    sketchCtx.clearRect(0, 0, sketchCanvas.width, sketchCanvas.height);
    if (prevUrl) {
      drawDataUrlOnCanvas(prevUrl);
    }
    persistSketch(prevUrl || '');
  }

  function drawDataUrlOnCanvas(dataUrl) {
    const img = new Image();
    img.onload = function () {
      if (sketchCtx) {
        sketchCtx.drawImage(img, 0, 0);
      }
    };
    img.src = dataUrl;
  }

  function pushUndoSnapshot() {
    if (!sketchCanvas) {
      return;
    }
    undoStack.push(savedSketchUrl ? sketchCanvas.toDataURL('image/png') : '');
    if (undoStack.length > 25) {
      undoStack.shift();
    }
  }

  function getResolvedPenColor() {
    if (activeColor !== 'auto') {
      return activeColor;
    }
    return getComputedStyle(document.body).getPropertyValue('--sp-pen-auto').trim() || '#e6e8ec';
  }

  function drawDotAt(x, y, color) {
    sketchCtx.save();
    sketchCtx.globalCompositeOperation = 'source-over';
    sketchCtx.fillStyle = color;
    sketchCtx.beginPath();
    sketchCtx.arc(x, y, DOT_RADIUS_PX, 0, Math.PI * 2);
    sketchCtx.fill();
    sketchCtx.restore();
  }

  function beginStrokeAt(pt) {
    lastStrokePoint = pt;
    distSinceLastDot = 0;

    if (!isEraser && activeStyle === 'dotted') {
      drawDotAt(pt.x, pt.y, getResolvedPenColor());
      return;
    }

    sketchCtx.lineCap = 'round';
    sketchCtx.lineJoin = 'round';
    if (isEraser) {
      sketchCtx.globalCompositeOperation = 'destination-out';
      sketchCtx.lineWidth = 14;
    } else {
      sketchCtx.globalCompositeOperation = 'source-over';
      sketchCtx.strokeStyle = getResolvedPenColor();
      sketchCtx.lineWidth = 2.2;
    }
    drawDotOrSegment(pt, pt);
  }

  function extendStrokeTo(pt) {
    if (!lastStrokePoint) {
      beginStrokeAt(pt);
      return;
    }

    if (!isEraser && activeStyle === 'dotted') {
      const color = getResolvedPenColor();
      let currX = lastStrokePoint.x;
      let currY = lastStrokePoint.y;
      let dx = pt.x - currX;
      let dy = pt.y - currY;
      let segLen = Math.hypot(dx, dy);

      while (segLen > 0 && distSinceLastDot + segLen >= DOT_SPACING_PX) {
        const need = DOT_SPACING_PX - distSinceLastDot;
        const t = need / segLen;
        currX += dx * t;
        currY += dy * t;
        drawDotAt(currX, currY, color);
        dx = pt.x - currX;
        dy = pt.y - currY;
        segLen = Math.hypot(dx, dy);
        distSinceLastDot = 0;
      }

      distSinceLastDot += segLen;
      lastStrokePoint = pt;
      return;
    }

    drawDotOrSegment(lastStrokePoint, pt);
    lastStrokePoint = pt;
  }

  function drawDotOrSegment(fromPt, toPt) {
    sketchCtx.beginPath();
    sketchCtx.moveTo(fromPt.x, fromPt.y);
    sketchCtx.lineTo(toPt.x, toPt.y);
    sketchCtx.stroke();
  }

  function getCanvasCoords(evt) {
    const rect = sketchCanvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top,
    };
  }

  function startShiftStroke(pt) {
    if (!sketchCtx || !pt) {
      return;
    }
    pushUndoSnapshot();
    isShiftDrawing = true;
    beginStrokeAt(pt);
  }

  function stopShiftStroke() {
    if (!isShiftDrawing || !sketchCtx) {
      return;
    }
    isShiftDrawing = false;
    lastStrokePoint = null;
    sketchCtx.globalCompositeOperation = 'source-over';
    persistSketch(sketchCanvas.toDataURL('image/png'));
  }

  function onPointerDown(evt) {
    if (!sketchCtx || evt.button !== 0 || isShiftDrawing) {
      return;
    }
    pushUndoSnapshot();
    isMouseDrawing = true;
    sketchCanvas.setPointerCapture(evt.pointerId);
    const pt = getCanvasCoords(evt);
    lastCanvasPoint = pt;
    beginStrokeAt(pt);
  }

  function onPointerMove(evt) {
    if (!sketchCtx) {
      return;
    }
    const pt = getCanvasCoords(evt);
    lastCanvasPoint = pt;

    if (isMouseDrawing) {
      extendStrokeTo(pt);
      return;
    }

    if (evt.shiftKey) {
      setShiftIndicator(true);
      if (!isShiftDrawing) {
        startShiftStroke(pt);
      } else {
        extendStrokeTo(pt);
      }
    } else if (isShiftDrawing) {
      setShiftIndicator(false);
      stopShiftStroke();
    }
  }

  function onPointerUp() {
    if (!isMouseDrawing || !sketchCtx) {
      return;
    }
    isMouseDrawing = false;
    lastStrokePoint = null;
    sketchCtx.globalCompositeOperation = 'source-over';
    persistSketch(sketchCanvas.toDataURL('image/png'));
  }

  function persistSketch(dataUrl) {
    savedSketchUrl = dataUrl;
    setSaveStatus('Saving...');
    chrome.storage.local.set({ [SKETCH_DATA_KEY]: dataUrl }, function () {
      setSaveStatus('Saved');
    });
  }

  function exportZipBundle() {
    if (!chrome.downloads || !chrome.downloads.download) {
      setSaveStatus('Downloads permission missing');
      return;
    }

    const rawName = document.getElementById('sp_problem_name_input').value;
    const folder = window.CFScratchpadUtils.sanitizeFolderName(rawName, new Date());
    const noteText = document.getElementById('sp_note_textarea').value;
    const mdContent = window.CFScratchpadUtils.buildNoteFileContent(rawName || folder, noteText);
    const mdBytes = new TextEncoder().encode(mdContent);
    const now = new Date();

    setSaveStatus('Zipping...');

    renderCroppedExportPngBytes(function (pngBytes) {
      const entries = [{ name: `${folder}/notes.md`, data: mdBytes, mtime: now }];
      if (pngBytes && pngBytes.length > 0) {
        entries.push({ name: `${folder}/sketch.png`, data: pngBytes, mtime: now });
      }

      const zipBytes = window.CFScratchpadUtils.buildZipBytes(entries);
      const zipBlob = new Blob([zipBytes], { type: 'application/zip' });
      const zipUrl = URL.createObjectURL(zipBlob);

      chrome.downloads.download(
        {
          url: zipUrl,
          filename: `${folder}.zip`,
          conflictAction: 'uniquify',
          saveAs: false,
        },
        function () {
          setTimeout(() => URL.revokeObjectURL(zipUrl), 15000);
          if (chrome.runtime.lastError) {
            setSaveStatus(`Error: ${chrome.runtime.lastError.message}`);
            return;
          }
          const suffix = pngBytes ? '' : ' (notes only)';
          setSaveStatus(`Downloaded ${folder}.zip${suffix}`);
        }
      );
    });
  }

  function renderCroppedExportPngBytes(callback) {
    if (!sketchCanvas || !sketchCtx) {
      callback(null);
      return;
    }

    const imageData = sketchCtx.getImageData(0, 0, sketchCanvas.width, sketchCanvas.height);
    const bounds = window.CFScratchpadUtils.computeTrimBounds(
      imageData.data,
      sketchCanvas.width,
      sketchCanvas.height,
      EXPORT_CROP_PADDING_PX
    );

    if (!bounds) {
      callback(null);
      return;
    }

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = bounds.width;
    exportCanvas.height = bounds.height;
    const exportCtx = exportCanvas.getContext('2d');

    const bgColor = getComputedStyle(document.body).getPropertyValue('--sp-canvas-export-bg').trim() || '#21242c';
    exportCtx.fillStyle = bgColor;
    exportCtx.fillRect(0, 0, bounds.width, bounds.height);
    exportCtx.drawImage(
      sketchCanvas,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      bounds.width,
      bounds.height
    );

    exportCanvas.toBlob(function (pngBlob) {
      if (!pngBlob) {
        callback(null);
        return;
      }
      pngBlob.arrayBuffer().then(function (buf) {
        callback(new Uint8Array(buf));
      }).catch(function () {
        callback(null);
      });
    }, 'image/png');
  }
})();
