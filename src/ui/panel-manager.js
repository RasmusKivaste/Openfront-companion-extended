(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    OFC.PanelManager = {
      makeDraggable(el, handle, onCommit) {
        let dragging = false;
        let ox = 0;
        let oy = 0;
  
        handle.addEventListener("pointerdown", (e) => {
          if (e.target.closest("button, input, select")) return;
          dragging = true;
          const rect = el.getBoundingClientRect();
          ox = e.clientX - rect.left;
          oy = e.clientY - rect.top;
          handle.setPointerCapture(e.pointerId);
        });
  
        handle.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          const nx = Math.max(4, Math.min(window.innerWidth - 80, e.clientX - ox));
          const ny = Math.max(4, Math.min(window.innerHeight - 40, e.clientY - oy));
          el.style.left = `${nx}px`;
          el.style.top = `${ny}px`;
        });
  
        handle.addEventListener("pointerup", () => {
          if (!dragging) return;
          dragging = false;
          onCommit({ x: parseInt(el.style.left, 10), y: parseInt(el.style.top, 10) });
        });
      },
  
      makeResizable(el, handle, onCommit, { minWidth = 520, minHeight = 320 } = {}) {
        let resizing = false;
        let sx = 0;
        let sy = 0;
        let sw = 0;
        let sh = 0;
  
        handle.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          resizing = true;
          sx = e.clientX;
          sy = e.clientY;
          const rect = el.getBoundingClientRect();
          sw = rect.width;
          sh = rect.height;
          handle.setPointerCapture(e.pointerId);
        });
  
        handle.addEventListener("pointermove", (e) => {
          if (!resizing) return;
          const nw = Math.max(minWidth, Math.min(window.innerWidth - 24, sw + (e.clientX - sx)));
          const nh = Math.max(minHeight, Math.min(window.innerHeight - 24, sh + (e.clientY - sy)));
          el.style.width = `${nw}px`;
          el.style.height = `${nh}px`;
        });
  
        handle.addEventListener("pointerup", () => {
          if (!resizing) return;
          resizing = false;
          onCommit({ width: parseInt(el.style.width, 10), height: parseInt(el.style.height, 10) });
        });
      },
    };
  })();