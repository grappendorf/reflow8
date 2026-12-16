//! Language of the program: German when the system is set to German, otherwise
//! English. The web part gets the same answer, see `language_plugin`.

use std::sync::LazyLock;

/// Same order as gettext: LANGUAGE (a list such as "de:en"), then LC_ALL,
/// LC_MESSAGES, LANG. LANGUAGE does not count when the locale is plain "C".
fn is_german(var: impl Fn(&str) -> Option<String>) -> bool {
    let set = |name: &str| var(name).filter(|value| !value.is_empty());
    let locale = set("LC_ALL")
        .or_else(|| set("LC_MESSAGES"))
        .or_else(|| set("LANG"))
        .unwrap_or_default();
    let plain = matches!(locale.split('.').next(), Some("" | "C" | "POSIX"));
    let wanted = if plain { locale } else { set("LANGUAGE").unwrap_or(locale) };
    let first = wanted.split(':').next().unwrap_or_default().to_ascii_lowercase();
    first.split(['_', '-', '.', '@']).next() == Some("de")
}

static GERMAN: LazyLock<bool> = LazyLock::new(|| is_german(|name| std::env::var(name).ok()));

/// The text in the user's language.
pub fn tr(english: &'static str, german: &'static str) -> &'static str {
    if *GERMAN { german } else { english }
}

/// Tells every window the language before its page runs.
pub fn language_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("language")
        .js_init_script(format!("window.__REFLOW8_LANG__ = \"{}\";", tr("en", "de")))
        .build()
}

#[cfg(test)]
mod tests {
    use super::is_german;

    fn german(vars: &[(&str, &str)]) -> bool {
        is_german(|name| vars.iter().find(|(key, _)| *key == name).map(|(_, v)| v.to_string()))
    }

    #[test]
    fn follows_the_system_language() {
        assert!(german(&[("LANG", "de_DE.utf8")]));
        assert!(german(&[("LANG", "de_AT.UTF-8"), ("LANGUAGE", "")]));
        assert!(german(&[("LANG", "en_US.UTF-8"), ("LANGUAGE", "de:en")]));
        assert!(!german(&[("LANG", "de_DE.UTF-8"), ("LANGUAGE", "en_US:de")]));
        assert!(!german(&[("LANG", "de_DE.UTF-8"), ("LC_ALL", "en_US.UTF-8")]));
        assert!(german(&[("LANG", "en_US.UTF-8"), ("LC_MESSAGES", "de_DE.UTF-8")]));
        assert!(!german(&[("LANG", "C.UTF-8"), ("LANGUAGE", "de")]));
        assert!(!german(&[("LANG", "fr_FR.UTF-8")]));
        assert!(!german(&[]));
    }
}
