//! The installed font families, for the completion of `editor.fontFamily`
//! (EDITOR_SPEC §11). macOS only until step 45: an empty list elsewhere.

use serde::Serialize;
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Font {
    pub name: String,
    /// Monospace, or "duospace" (iA Writer Duo / Quattro).
    pub mono: bool,
}

/// Every family, by name; read once: a font installed while pome
/// runs shows after a restart. `async`: off the main thread.
#[tauri::command(async)]
pub fn list_fonts() -> &'static [Font] {
    static FONTS: OnceLock<Vec<Font>> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut fonts = installed();
        for f in &mut fonts {
            f.mono |= is_duospace(&f.name);
        }
        fonts.sort_by_cached_key(|f| f.name.to_lowercase());
        fonts
    })
}

/// Fonts with two or three widths, which the OS doesn't flag as monospace;
/// `iMWriting`: their Nerd Fonts name.
fn is_duospace(name: &str) -> bool {
    [
        "iA Writer Duo",
        "iA Writer Quattro",
        "iMWriting Duo",
        "iMWriting Quat",
    ]
    .iter()
    .any(|p| name.starts_with(p))
}

#[cfg(not(target_os = "macos"))]
fn installed() -> Vec<Font> {
    Vec::new()
}

#[cfg(target_os = "macos")]
fn installed() -> Vec<Font> {
    use objc2_core_foundation::{CFArray, CFDictionary, CFNumber, CFString, CFType};
    use objc2_core_text::{
        CTFontDescriptor, CTFontManagerCopyAvailableFontFamilyNames, CTFontSymbolicTraits,
        kCTFontFamilyNameAttribute, kCTFontSymbolicTrait, kCTFontTraitsAttribute,
    };

    let is_mono = |family: &CFString| -> Option<bool> {
        // SAFETY: the keys are Core Text's constants; the attributes are a
        // dictionary of strings, as `with_attributes` needs, and the traits
        // attribute is documented as a dictionary with string keys.
        unsafe {
            let attributes = CFDictionary::<CFString, CFType>::from_slices(
                &[kCTFontFamilyNameAttribute],
                &[family],
            );
            let font = CTFontDescriptor::with_attributes(attributes.as_opaque())
                .matching_font_descriptor(None)?;
            let traits = font
                .attribute(kCTFontTraitsAttribute)?
                .downcast::<CFDictionary>()
                .ok()?;
            let traits = traits.cast_unchecked::<CFString, CFType>();
            let symbolic = traits.get(kCTFontSymbolicTrait)?;
            let bits = symbolic.downcast_ref::<CFNumber>()?.as_i64()?;
            Some(bits & i64::from(CTFontSymbolicTraits::TraitMonoSpace.0) != 0)
        }
    };
    // SAFETY: documented to return an array of strings.
    let families = unsafe {
        objc2_core_foundation::CFRetained::cast_unchecked::<CFArray<CFString>>(
            CTFontManagerCopyAvailableFontFamilyNames(),
        )
    };
    families
        .iter()
        .map(|family| Font {
            name: family.to_string(),
            mono: is_mono(&family).unwrap_or(false),
        })
        // The system's private fonts (`.SF NS`).
        .filter(|f| !f.name.starts_with('.'))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duospace_by_name() {
        assert!(is_duospace("iA Writer Duo S"));
        assert!(is_duospace("iA Writer Quattro V"));
        assert!(!is_duospace("Duo Sans"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn lists_the_installed_fonts() {
        let start = std::time::Instant::now();
        let fonts = list_fonts();
        println!("{} fonts in {:?}", fonts.len(), start.elapsed());
        let mono = |name: &str| fonts.iter().find(|f| f.name == name).map(|f| f.mono);
        assert_eq!(mono("Menlo"), Some(true));
        assert_eq!(mono("Courier New"), Some(true));
        assert_eq!(mono("Helvetica"), Some(false));
        assert_eq!(mono("Times New Roman"), Some(false));
        assert!(fonts.iter().all(|f| !f.name.starts_with('.')));
    }
}
