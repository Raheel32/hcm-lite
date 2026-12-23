import { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { t } from "../i18n/index.js";
import { Modal } from "./forms.jsx";
import { Alert, Button } from "./ui.jsx";

const SIDE = 480;

// The middle of the picture as a small JPEG. A canvas writes no place, time or device into it.
function snap(video) {
  const size = Math.min(video.videoWidth, video.videoHeight);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  canvas.getContext("2d").drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, SIDE, SIDE);
  return canvas.toDataURL("image/jpeg", 0.7);
}

// The selfie at check-in. It can always be skipped: a broken camera must not stop anyone.
export function SelfieDialog({ busy, error, onSend, onClose }) {
  const video = useRef(null);
  const stream = useRef(null);
  const [photo, setPhoto] = useState("");
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let closed = false;
    const stop = () => stream.current?.getTracks().forEach((track) => track.stop());
    if (!navigator.mediaDevices?.getUserMedia) { setProblem("This browser cannot use a camera."); return undefined; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: false })
      .then((live) => {
        stream.current = live;
        if (closed) stop();
        else video.current.srcObject = live;
      })
      .catch((err) => !closed && setProblem(err.name === "NotAllowedError"
        ? "The camera is blocked. Allow it in the browser's settings for this page, or continue without a photo."
        : "The camera could not be started. You can continue without a photo."));
    return () => { closed = true; stop(); }; // the camera light goes off with the dialog
  }, []);

  return (
    <Modal title="Photo for your check-in" subtitle="HR and the Admin can see it. It is deleted after 30 days." icon="photo_camera" onClose={onClose}>
      <div className="space-y-space-md p-space-lg">
        {problem ? <Alert tone="warning">{problem}</Alert> : (
          <div className="relative mx-auto aspect-square w-full max-w-72 overflow-hidden rounded-xl bg-inverse-surface">
            <video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} aria-label={t("Camera picture")}
              className={`h-full w-full -scale-x-100 object-cover ${photo ? "invisible" : ""}`} />
            {photo && <img src={photo} alt={t("Your photo")} className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />}
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap justify-center gap-space-sm">
          {!problem && !photo && <Button type="button" icon="photo_camera" disabled={!ready} onClick={() => setPhoto(snap(video.current))}>Take photo</Button>}
          {photo && <Button type="button" icon="login" disabled={busy} onClick={() => onSend(photo.split(",")[1])}>{busy ? "Checking in…" : "Check in"}</Button>}
          {photo && <Button type="button" variant="secondary" disabled={busy} onClick={() => setPhoto("")}>Take it again</Button>}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-space-sm bg-surface-container-low px-space-lg py-space-md">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onSend(null)}>Check in without a photo</Button>
        <Button type="button" variant="secondary" data-cancel disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  );
}

// For HR and the Admin
export function PhotoDialog({ employeeId, day, name, onClose }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let closed = false;
    api(`/attendance/photos/${employeeId}/${day}`, { raw: true }).then((res) => res.blob()).then((blob) => {
      const reader = new FileReader();
      reader.onload = () => !closed && setSrc(reader.result);
      reader.readAsDataURL(blob);
    }).catch((err) => !closed && setError(err.message));
    return () => { closed = true; };
  }, [employeeId, day]);
  return (
    <Modal title={`Check-in photo of ${name}`} subtitle="Deleted automatically after 30 days." icon="photo_camera" onClose={onClose}>
      <div className="p-space-lg">
        {error ? <Alert>{error}</Alert> : (
          <div className="mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-xl bg-surface-container">
            {src && <img src={src} alt={`${name} at check-in`} className="h-full w-full object-cover" />}
          </div>
        )}
      </div>
      <div className="flex justify-end bg-surface-container-low px-space-lg py-space-md"><Button type="button" variant="secondary" data-cancel onClick={onClose}>Close</Button></div>
    </Modal>
  );
}
