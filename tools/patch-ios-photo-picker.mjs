import { readFile, writeFile } from 'node:fs/promises';

// Capacitor Camera 7.0.5 asks for full-library access even though PHPicker only
// needs the user-selected item providers. Keep camera and gallery-save permission
// behavior intact. Fail closed on dependency changes so this patch is reviewed.
const root = new URL('../', import.meta.url);
const packageUrl = new URL('node_modules/@capacitor/camera/package.json', root);
const { version } = JSON.parse(await readFile(packageUrl, 'utf8'));
if (version !== '7.0.5') throw new Error(`Review iOS photo picker patch for Camera ${version}`);
const file = new URL('node_modules/@capacitor/camera/ios/Sources/CameraPlugin/CameraPlugin.swift', root);
const marker = '// NAVA: PHPicker grants access only to explicitly selected items.';
let source = await readFile(file, 'utf8');
if (!source.includes(marker)) {
  const start = source.indexOf('    func showPhotos() {');
  const end = source.indexOf('    func presentCameraPicker()', start);
  const oldBody = source.slice(start, end);
  const configuration = 'PHPickerConfiguration(photoLibrary: PHPhotoLibrary.shared())';
  if (start < 0 || end < 0 || !oldBody.includes('PHPhotoLibrary.requestAuthorization') || !source.includes(configuration)) {
    throw new Error('Unexpected Camera source; photo picker patch was not applied.');
  }
  source = source.slice(0, start) + `    func showPhotos() {
        ${marker}
        presentSystemAppropriateImagePicker()
    }

` + source.slice(end);
  // No PHAsset identifiers: read the chosen files through NSItemProvider only.
  source = source.replace(configuration, 'PHPickerConfiguration()');
  await writeFile(file, source);
}
const body = source.slice(source.indexOf('    func showPhotos() {'), source.indexOf('    func presentCameraPicker()'));
if (body.includes('PHPhotoLibrary') || !body.includes('presentSystemAppropriateImagePicker()') || source.includes('PHPickerConfiguration(photoLibrary:')) {
  throw new Error('Photo picker permission boundary verification failed.');
}
console.log('iOS PHPicker uses selected-item access; camera/gallery-save permissions unchanged.');

// Public UIKit overlay API: retain Apple's camera controls and add a photo-library switch.
const galleryMarker = '// NAVA: camera-to-library switch, preserving the pending picker call.';
if (!source.includes(galleryMarker)) {
  const replaceOnce = (before, after) => {
    if (source.split(before).length !== 2) throw new Error('Camera gallery patch requires source review');
    source = source.replace(before, after);
  };
  replaceOnce('    private var multiple = false', '    private var multiple = false\n    private var navaReturnToCamera = false');
  replaceOnce('        picker.sourceType = .camera', `        picker.sourceType = .camera
        ${galleryMarker}
        let overlay = NavaCameraLibraryOverlay(frame: picker.view.bounds)
        overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        let library = UIButton(type: .system)
        library.setImage(UIImage(systemName: "photo.on.rectangle"), for: .normal)
        library.setTitle(" " + (call?.getString("promptLabelPhoto") ?? "Photos"), for: .normal)
        library.accessibilityIdentifier = "nava-camera-library"
        library.tintColor = .white
        library.backgroundColor = UIColor.black.withAlphaComponent(0.65)
        library.layer.cornerRadius = 22
        library.translatesAutoresizingMaskIntoConstraints = false
        overlay.addSubview(library)
        NSLayoutConstraint.activate([
            library.leadingAnchor.constraint(equalTo: overlay.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            library.topAnchor.constraint(equalTo: overlay.safeAreaLayoutGuide.topAnchor, constant: 12),
            library.heightAnchor.constraint(equalToConstant: 44),
            library.widthAnchor.constraint(greaterThanOrEqualToConstant: 104)
        ])
        library.addAction(UIAction { [weak self, weak picker] _ in
            guard let self, let picker, !self.navaReturnToCamera else { return }
            self.navaReturnToCamera = true
            picker.dismiss(animated: true) { self.showPhotos() }
        }, for: .touchUpInside)
        picker.cameraOverlayView = overlay`);
  replaceOnce('        picker.dismiss(animated: true, completion: nil)\n\n        guard !results.isEmpty else {', `        if navaReturnToCamera {
            navaReturnToCamera = false
            if results.isEmpty {
                picker.dismiss(animated: true) { self.presentCameraPicker() }
                return
            }
        }
        picker.dismiss(animated: true, completion: nil)

        guard !results.isEmpty else {`);
  source += `
// Transparent overlay must not intercept camera focus, shutter, cancel or lens controls.
private final class NavaCameraLibraryOverlay: UIView {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let target = super.hitTest(point, with: event)
        return target === self ? nil : target
    }
}
`;
  await writeFile(file, source);
}
console.log('iOS camera includes a library switch; cancelling the library returns to capture.');
const fallbackMarker = '// NAVA: photo selection stays available without camera access.';
if (!source.includes(fallbackMarker)) {
  for (const before of ['call?.reject("Camera not available while running in Simulator")', 'call?.reject("User denied access to camera")', 'self?.call?.reject("User denied access to camera")']) {
    if (!source.includes(before)) throw new Error('Camera permission fallback requires source review');
    const after = before.startsWith('self?')
      ? 'DispatchQueue.main.async { self?.showPhotos() }'
      : 'showPhotos()';
    // Replace the self-qualified expression first to avoid a partial replacement.
    if (!before.startsWith('self?')) source = source.replace('            ' + before, '            ' + after);
    else source = source.replace(before, after);
  }
  source += '\n' + fallbackMarker + '\n';
  await writeFile(file, source);
}
