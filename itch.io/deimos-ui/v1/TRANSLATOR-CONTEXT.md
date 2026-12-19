# Translator context

This catalog translates the fixed labels and short actions in the itch.io web interface. It does not translate game titles, creator names, comments, descriptions, reviews, jam submissions, or other user-generated page text. Those remain in Deimos's separate, user-controlled loopback translation flow.

Translate each message as interface text in its named context. Keep it concise enough for a button, menu item, tab, filter, or section heading. Preserve the action and scope of the English source; do not add promises, change account or purchase meaning, or translate product names such as itch.io, Marte, Phobos, and Deimos. Use the target language's normal register and punctuation.

The canonical source has 67 stable message IDs. The `companion.*` messages are shared labels consumed by the suite integration. Preserve their meaning so Phobos and Marte can expose entry points while Deimos remains the sole owner of translation preferences and provider dispatch.

Each catalog entry identifies the required language tag and writing script. Translate for that exact variety and script. A related language, fallback language, or same-script language is not a substitute. If accurate strings for the requested target cannot be supplied, leave its dictionary absent and document the gap.

The dictionaries are generated drafts unless independent review evidence is explicitly recorded. Set `nativeSpeakerReview` to `false` unless that review actually occurred. Do not imply that machine generation, lexical lookup, or this context note is a human review.
