import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { findIPhonePreviewDevice } from "../constants/iphonePreviewDevices";

function currentClock() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

// Public browser preview has one device and no developer simulation controls.
export default function DesktopDevicePreviewChrome() {
  const [clock, setClock] = useState(currentClock);
  const previewRef = useRef<HTMLDivElement>(null);
  const device = findIPhonePreviewDevice("iphone-15-plus");
  const { calibration } = device;

  useEffect(() => {
    const update = () => setClock(currentClock());
    const interval = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", update);
    };
  }, []);

  useLayoutEffect(() => {
    const stage = previewRef.current?.parentElement;
    if (!stage) return;
    const desktopPreview = window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 700px)");
    const setMetric = (name: string, value: number) => stage.style.setProperty(name, `${value}px`);

    stage.dataset.navaPreviewDevice = device.id;
    stage.dataset.navaPreviewCutout = device.cutout;
    stage.dataset.navaPreviewUpperControl = device.upperControl;
    stage.dataset.navaPreviewCameraControl = device.cameraControl ? "true" : "false";
    setMetric("--nava-device-width", device.logicalWidth);
    setMetric("--nava-device-height", device.logicalHeight);
    setMetric("--nava-device-radius", calibration.shellRadius);
    setMetric("--nava-system-safe-top", calibration.safeTop);
    setMetric("--nava-cutout-top", calibration.cutout.top);
    setMetric("--nava-cutout-width", calibration.cutout.width);
    setMetric("--nava-cutout-height", calibration.cutout.height);
    setMetric("--nava-cutout-radius", calibration.cutout.radius);
    setMetric("--nava-status-center", calibration.status.centerY);
    setMetric("--nava-status-height", calibration.status.height);
    setMetric("--nava-status-time-left", calibration.status.timeLeft);
    setMetric("--nava-status-time-width", calibration.status.timeWidth);
    setMetric("--nava-status-signal-left", calibration.status.signalLeft);
    setMetric("--nava-status-signal-width", calibration.status.signalWidth);
    setMetric("--nava-status-wifi-left", calibration.status.wifiLeft);
    setMetric("--nava-status-wifi-width", calibration.status.wifiWidth);
    setMetric("--nava-status-battery-left", calibration.status.batteryLeft);
    setMetric("--nava-status-battery-width", calibration.status.batteryWidth);
    setMetric("--nava-home-indicator-bottom", calibration.homeIndicator.bottom);
    setMetric("--nava-home-indicator-width", calibration.homeIndicator.width);
    setMetric("--nava-home-indicator-height", calibration.homeIndicator.height);

    const updateScale = () => {
      if (!desktopPreview.matches) {
        stage.style.removeProperty("--nava-preview-scale");
        return;
      }
      const availableHeight = Math.max(1, window.innerHeight - 52);
      const availableWidth = Math.max(1, window.innerWidth - 52);
      const scale = Math.min(1, availableHeight / device.logicalHeight, availableWidth / device.logicalWidth);
      stage.style.setProperty("--nava-preview-scale", scale.toFixed(6));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    desktopPreview.addEventListener("change", updateScale);
    return () => {
      window.removeEventListener("resize", updateScale);
      desktopPreview.removeEventListener("change", updateScale);
      stage.style.removeProperty("--nava-preview-scale");
      for (const property of [
        "--nava-device-width",
        "--nava-device-height",
        "--nava-device-radius",
        "--nava-system-safe-top",
        "--nava-cutout-top",
        "--nava-cutout-width",
        "--nava-cutout-height",
        "--nava-cutout-radius",
        "--nava-status-center",
        "--nava-status-height",
        "--nava-status-time-left",
        "--nava-status-time-width",
        "--nava-status-signal-left",
        "--nava-status-signal-width",
        "--nava-status-wifi-left",
        "--nava-status-wifi-width",
        "--nava-status-battery-left",
        "--nava-status-battery-width",
        "--nava-home-indicator-bottom",
        "--nava-home-indicator-width",
        "--nava-home-indicator-height",
      ]) stage.style.removeProperty(property);
      delete stage.dataset.navaPreviewDevice;
      delete stage.dataset.navaPreviewCutout;
      delete stage.dataset.navaPreviewUpperControl;
      delete stage.dataset.navaPreviewCameraControl;
    };
  }, [calibration, device]);

  return (
      <div
        ref={previewRef}
        className="nava-device-preview"
        aria-hidden="true"
        data-preview-only="desktop-device-chrome"
      >
        <span className={`nava-device-side-button nava-device-side-button--${device.upperControl}`} />
        <span className="nava-device-side-button nava-device-side-button--volume-up" />
        <span className="nava-device-side-button nava-device-side-button--volume-down" />
        <span className="nava-device-side-button nava-device-side-button--power" />
        {device.cameraControl && <span className="nava-device-side-button nava-device-side-button--camera-control" />}
        <div className="nava-device-status-bar">
          <time>{clock}</time>
          {device.cutout === "dynamic-island" ? (
            <span className="nava-device-cutout nava-device-dynamic-island"><i /></span>
          ) : (
            <span className="nava-device-cutout nava-device-notch"><i className="nava-device-notch-speaker" /><i className="nava-device-notch-camera" /></span>
          )}
          <span className="nava-device-status-icons">
            <svg className="nava-device-signal" viewBox="0 0 18 13">
              <rect x="1" y="8" width="2.5" height="4" rx="1" />
              <rect x="5.5" y="6" width="2.5" height="6" rx="1" />
              <rect x="10" y="3.5" width="2.5" height="8.5" rx="1" />
              <rect x="14.5" y="1" width="2.5" height="11" rx="1" />
            </svg>
            <svg className="nava-device-wifi" viewBox="0 0 18 14">
              <path d="M1.3 4.5C5.7.8 12.3.8 16.7 4.5M4.1 7.7c2.8-2.3 7-2.3 9.8 0M7.2 10.7c1-.8 2.6-.8 3.6 0" />
              <circle cx="9" cy="12.4" r="1" />
            </svg>
            <span className="nava-device-battery"><i /></span>
          </span>
        </div>
        <span className="nava-device-home-indicator" />
      </div>
  );
}
