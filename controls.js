/**
 * Keyboard and pointer/touch input manager for GyroCable.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  function createControls(options = {}) {
    const handlers = typeof options === 'function' ? { onPause: options } : options;
    const pressed = new Set();
    let touchSteer = 0;
    let touchGyro = false;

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
      if (event.key === 'Enter' && handlers.onOverlayAction && handlers.onOverlayAction()) {
        return;
      }

      pressed.add(event.code === 'Space' ? 'space' : key);
    };

    const onKeyUp = (event) => {
      const key = event.key.toLowerCase();
      pressed.delete(event.code === 'Space' ? 'space' : key);
    };

    const clearPressed = () => {
      pressed.clear();
      touchSteer = 0;
      touchGyro = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearPressed);

    const cleanupFns = [];

    document.querySelectorAll('[data-steer]').forEach((button) => {
      const direction = Number(button.dataset.steer);
      const onDown = (event) => {
        event.preventDefault();
        touchSteer = direction;
        if (button.setPointerCapture) button.setPointerCapture(event.pointerId);
      };
      const release = () => {
        if (touchSteer === direction) touchSteer = 0;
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

    document.querySelectorAll('[data-gyro]').forEach((button) => {
      const onDown = (event) => {
        event.preventDefault();
        touchGyro = true;
        if (button.setPointerCapture) button.setPointerCapture(event.pointerId);
      };
      const release = () => {
        touchGyro = false;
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

    function getSteer() {
      const left = pressed.has('arrowleft') || pressed.has('a');
      const right = pressed.has('arrowright') || pressed.has('d');
      if (left === right) return touchSteer;
      return left ? -1 : 1;
    }

    function isGyroPressed() {
      return pressed.has('space') || touchGyro;
    }

    return {
      getSteer,
      isGyroPressed,
      getInput() {
        return {
          steer: getSteer(),
          gyro: isGyroPressed()
        };
      },
      destroy() {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearPressed);
        cleanupFns.forEach((fn) => fn());
      }
    };
  }

  GyroCable.Controls = { createControls };
})(window);
