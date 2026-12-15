# Media Properties for Obsidian

**English** · [한국어](README.ko.md) · [Report an issue](https://github.com/socio2643/obsidian-media-properties/issues/new/choose)

Write a Markdown note beneath an image, video, audio file or PDF. The note, tags and custom properties travel with the file, not a companion `.md` file.

> [!WARNING]
> **Experimental · macOS desktop.** Edits automatically rewrite the original file. Try a copy first and keep a backup. Do not edit signed PDFs. Sharing a file can also share the notes and tags inside it.

## A first note

1. Open a video in Obsidian. Drag the divider to resize the player without cropping it.
2. Add a tag and type a note below the player. Drag a vault file from Obsidian’s **File explorer** into the editable note to insert a link at the caret.
3. Open the linked file and check **Backlinks → Linked mentions** for the video. Use the book icon to preview the note.

Changes save quietly after you pause typing. A warning appears if a write fails or another app changes the file during editing. Copy any unsaved text before reopening the file.

## Manual installation

Copy `main.js`, `manifest.json`, `styles.css` and the **entire** `tools/` directory into `<vault>/.obsidian/plugins/media-properties/`. Reload Obsidian and enable **Media Properties** under **Settings → Community plugins**. Keep your existing `data.json` when updating. Obsidian CLI is not required.

| Files | Metadata tools |
| --- | --- |
| JPG, JPEG, HEIC, PNG, WebP | Bundled ExifTool and system Perl |
| MP4, MOV, PDF | Bundled ExifTool and system Perl |
| MP3, FLAC, WAV | Python 3 with Mutagen, installed separately |
| MKV | `mkvextract` and `mkvpropedit` from MKVToolNix, installed separately |

The file must open in a supported Obsidian viewer. Format support depends on the viewer, codec and available tools. The plugin uses macOS utilities to copy and update files.

## Settings and limits

- **Settings → Media Properties** controls visible fields, defaults by extension, layout and optional Finder tag/comment sync. Finder does not display every embedded field.
- **Tags and backlinks** use an in-memory index of media opened during this session. Enable indexing of unopened media to include supported images, MP4, MOV and PDF at startup. This can download cloud-only files.
- **Backlinks** are added to the desktop Backlinks pane using version-dependent Obsidian internals. They do not register media notes as Markdown documents in the global graph. Renaming a target does not rewrite links inside media.
- **Portability:** other editors may strip metadata or ignore custom fields. Disabling the plugin removes the interface, not the data already written to files.

## Reporting problems

[Search existing issues](https://github.com/socio2643/obsidian-media-properties/issues) or use a Korean/English issue template. Include the file extension, Obsidian version and steps to reproduce. If a write fails, stop editing the original. Redact file paths and use a disposable sample instead of uploading private media.

## Third-party software

The bundled [ExifTool 13.69](https://github.com/exiftool/exiftool/tree/13.69) is by Phil Harvey. See its [copyright and terms](tools/exiftool/README) and [license file](tools/exiftool/LICENSE). These terms apply to ExifTool, not the entire plugin. Mutagen and MKVToolNix are optional external dependencies.
