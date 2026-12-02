/**
 * Unified Keyboard, Interactive Mouse, and Multi-Touch Control System.
 * Controls the cable-sheave gyroscope:
 *   - ArrowLeft / A : Rotate gyroscope left (counterclockwise stabilization)
 *   - ArrowRight / D: Rotate gyroscope right (clockwise stabilization)
 *   - Space         : Activate stabilization boost
 *   - 1 / 2 / 3     : Select Platform A, B, or C (multi-platform junction)
 *   - Mouse / Touch : Drag or click on Canvas or Gyro Dial; right-click for boost
 *   - Mobile        : Multi-touch steer & boost buttons + canvas touch drag
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function createControls(options = {}) {
    const handlers = typeof options === 'function' ? { onPause: options } : options;
    const pressed = new Set();
    let actionSeq = 0;
    let selectedPlatform = 0;
    const stabilizationKeys = new Set(['arrowleft', 'arrowright', 'a', 'd', 'space']);

    function setSelectedPlatform(index) {
      const next = clamp(Number(index) || 0, 0, 2);
      if (next !== selectedPlatform) {
        selectedPlatform = next;
        handlers.onSelectPlatform && handlers.onSelectPlatform(selectedPlatform);
      }
    }

    // Multi-touch button tracking keyed by pointerId so steer + boost work simultaneously
    const activeSteerPointers = new Map();
    const activeGyroPointers = new Set();

    // Interactive Mouse / Touch Canvas & Dial drag state
    const dragState = {
      active: false,
      pointerId: null,
      source: null, // 'canvas' | 'dial'
      anchorX: 0,
      anchorY: 0,
      currentX: 0,
      currentY: 0,
      width: 0,
      steer: 0,
      boost: false
    };

    const preventKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);

    const onKeyDown = (event) => {
      const key = event.key.toLowerCase();
      if (preventKeys.has(event.key) || event.code === 'Space') {
        if (!event.target || event.target.tagName !== 'SELECT') {
          event.preventDefault();
        }
      }
      if (event.repeat) return;

      if (event.key === 'Escape' && handlers.onEscape && handlers.onEscape()) {
        return;
      }
      if (key === 'p' || event.key === 'Escape') {
        handlers.onPause && handlers.onPause();
        return;
      }
      if (key === 'r') {
        handlers.onRestart && handlers.onRestart();
        return;
      }
      if (key === 'm') {
        handlers.onMuteToggle && handlers.onMuteToggle();
        return;
      }
      if (key === 'f') {
        handlers.onFullscreenToggle && handlers.onFullscreenToggle();
        return;
      }
      if (event.key === 'Enter' && handlers.onOverlayAction && handlers.onOverlayAction()) {
        return;
      }
      if (key === '1' || key === '2' || key === '3') {
        if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
          setSelectedPlatform(Number(key) - 1);
        }
        return;
      }

      const normalized = event.code === 'Space' ? 'space' : key;
      if (stabilizationKeys.has(normalized) && !pressed.has(normalized)) {
        if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
          actionSeq += 1;
        }
      }
      pressed.add(normalized);
    };

    const onKeyUp = (event) => {
      const key = event.key.toLowerCase();
      pressed.delete(event.code === 'Space' ? 'space' : key);
    };

    const clearAllInputs = () => {
      pressed.clear();
      activeSteerPointers.clear();
      activeGyroPointers.clear();
      resetDrag();
    };

    function resetDrag() {
      dragState.active = false;
      dragState.pointerId = null;
      dragState.source = null;
      dragState.steer = 0;
      dragState.boost = false;
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);

    const cleanupFns = [];

    // Touch / Pointer Platform Selection Buttons (1: A, 2: B, 3: C)
    document.querySelectorAll('[data-select-platform]').forEach((button) => {
      const idx = Number(button.dataset.selectPlatform);
      const onSelect = (event) => {
        event.preventDefault();
        if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
          setSelectedPlatform(idx);
        }
      };
      button.addEventListener('pointerdown', onSelect);
      cleanupFns.push(() => {
        button.removeEventListener('pointerdown', onSelect);
      });
    });

    // Touch / Pointer Steer Buttons (multi-touch safe)
    document.querySelectorAll('[data-steer]').forEach((button) => {
      const direction = Number(button.dataset.steer);
      const onDown = (event) => {
        event.preventDefault();
        if (!activeSteerPointers.has(event.pointerId)) {
          if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
            actionSeq += 1;
          }
        }
        activeSteerPointers.set(event.pointerId, direction);
        button.classList.add('is-pressed');
        if (button.setPointerCapture) button.setPointerCapture(event.pointerId);
      };
      const release = (event) => {
        activeSteerPointers.delete(event.pointerId);
        const stillPressed = Array.from(activeSteerPointers.values()).includes(direction);
        if (!stillPressed) button.classList.remove('is-pressed');
      };
      button.addEventListener('pointerdown', onDown);
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
      cleanupFns.push(() => {
        button.removeEventListener('pointerdown', onDown);
        button.removeEventListener('pointerup', release);
        button.removeEventListener('pointercancel', release);
        button.removeEventListener('lostpointercapture', release);
      });
    });

    // Touch / Pointer Boost Buttons
    document.querySelectorAll('[data-gyro]').forEach((button) => {
      const onDown = (event) => {
        event.preventDefault();
        if (!activeGyroPointers.has(event.pointerId)) {
          if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
            actionSeq += 1;
          }
        }
        activeGyroPointers.add(event.pointerId);
        button.classList.add('is-pressed');
        if (button.setPointerCapture) button.setPointerCapture(event.pointerId);
      };
      const release = (event) => {
        activeGyroPointers.delete(event.pointerId);
        if (activeGyroPointers.size === 0) button.classList.remove('is-pressed');
      };
      button.addEventListener('pointerdown', onDown);
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
      cleanupFns.push(() => {
        button.removeEventListener('pointerdown', onDown);
        button.removeEventListener('pointerup', release);
        button.removeEventListener('pointercancel', release);
        button.removeEventListener('lostpointercapture', release);
      });
    });

    // Interactive Mouse / Touch Drag on Canvas and Gyro Dial
    function bindInteractiveSurface(element, source, sensitivityPx) {
      if (!element) return;

      const computeSteer = (clientX, rect, isRightButton, shiftKey) => {
        const localX = clientX - rect.left;
        const dx = localX - dragState.anchorX;
        if (isRightButton) {
          dragState.boost = true;
        } else {
          dragState.boost = shiftKey;
        }

        if (Math.abs(dx) >= 6) {
          dragState.steer = clamp(dx / sensitivityPx, -1, 1);
        } else if (source === 'dial') {
          const offset = (localX - rect.width * 0.5) / (rect.width * 0.5);
          dragState.steer = clamp(offset, -1, 1);
        } else {
          // Click-and-hold left/right half of canvas gently rotates gyro
          dragState.steer = localX < rect.width * 0.5 ? -0.75 : 0.75;
        }
      };

      const onDown = (event) => {
        if (event.button !== 0 && event.button !== 2 && event.pointerType === 'mouse') return;
        event.preventDefault();
        if (!handlers.isGameplayActive || handlers.isGameplayActive()) {
          actionSeq += 1;
        }
        const rect = element.getBoundingClientRect();
        dragState.active = true;
        dragState.pointerId = event.pointerId;
        dragState.source = source;
        dragState.anchorX = event.clientX - rect.left;
        dragState.anchorY = event.clientY - rect.top;
        dragState.currentX = dragState.anchorX;
        dragState.currentY = dragState.anchorY;
        dragState.width = rect.width;
        computeSteer(event.clientX, rect, event.button === 2, event.shiftKey);
        if (element.setPointerCapture) element.setPointerCapture(event.pointerId);
      };

      const onMove = (event) => {
        if (!dragState.active || dragState.pointerId !== event.pointerId) return;
        const rect = element.getBoundingClientRect();
        dragState.currentX = event.clientX - rect.left;
        dragState.currentY = event.clientY - rect.top;
        computeSteer(event.clientX, rect, (event.buttons & 2) === 2, event.shiftKey);
      };

      const onUp = (event) => {
        if (dragState.pointerId !== event.pointerId) return;
        resetDrag();
      };

      const onContextMenu = (event) => {
        event.preventDefault();
      };

      element.addEventListener('pointerdown', onDown);
      element.addEventListener('pointermove', onMove);
      element.addEventListener('pointerup', onUp);
      element.addEventListener('pointercancel', onUp);
      element.addEventListener('lostpointercapture', onUp);
      element.addEventListener('contextmenu', onContextMenu);

      cleanupFns.push(() => {
        element.removeEventListener('pointerdown', onDown);
        element.removeEventListener('pointermove', onMove);
        element.removeEventListener('pointerup', onUp);
        element.removeEventListener('pointercancel', onUp);
        element.removeEventListener('lostpointercapture', onUp);
        element.removeEventListener('contextmenu', onContextMenu);
      });
    }

    bindInteractiveSurface(document.getElementById('game-canvas'), 'canvas', 72);
    bindInteractiveSurface(document.getElementById('gyro-dial'), 'dial', 36);

    function getTouchButtonSteer() {
      if (activeSteerPointers.size === 0) return 0;
      const values = Array.from(activeSteerPointers.values());
      return values[values.length - 1];
    }

    function getSteer() {
      const left = pressed.has('arrowleft') || pressed.has('a');
      const right = pressed.has('arrowright') || pressed.has('d');
      if (left !== right) return left ? -1 : 1;

      const touchBtn = getTouchButtonSteer();
      if (touchBtn !== 0) return touchBtn;

      if (dragState.active) return dragState.steer;
      return 0;
    }

    function isGyroPressed() {
      return pressed.has('space') || activeGyroPointers.size > 0 || (dragState.active && dragState.boost);
    }

    return {
      getSteer,
      isGyroPressed,
      setSelectedPlatform,
      clearInputs: clearAllInputs,
      getSelectedPlatform() {
        return selectedPlatform;
      },
      getPointerState() {
        if (!dragState.active || dragState.source !== 'canvas') return null;
        return {
          anchorX: dragState.anchorX,
          anchorY: dragState.anchorY,
          currentX: dragState.currentX,
          currentY: dragState.currentY,
          steer: dragState.steer,
          boost: dragState.boost
        };
      },
      getInput() {
        return {
          steer: getSteer(),
          gyro: isGyroPressed(),
          actionSeq,
          selectedPlatform
        };
      },
      destroy() {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearAllInputs);
        cleanupFns.forEach((fn) => fn());
      }
    };
  }

  GyroCable.Controls = { createControls };
})(window);
