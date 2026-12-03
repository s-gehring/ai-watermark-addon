AI Watermark prüft Bilder auf den Webseiten, die Sie besuchen, auf Anzeichen von AI-Generierung und markiert Treffer mit einem kleinen Badge. Ein Klick auf das Badge zeigt Details.

**Was geprüft wird**
Jedes Bild, dessen kürzere Seite mindestens 200 px misst, durchläuft bis zu drei Prüfungen:

- **Metadaten:** AI-Kennzeichnungen in C2PA-Manifesten und IPTC/XMP, Generierungsparameter von Stable Diffusion, ComfyUI, NovelAI und InvokeAI sowie das chinesische AIGC-Label.
- **SynthID-Wasserzeichen:** Das unsichtbare Wasserzeichen, das Google (Gemini, Imagen) und OpenAI (ChatGPT) in generierte Bilder einbetten.
- **Modell:** Ein Bildklassifikator, der schätzt, wie wahrscheinlich ein Bild AI-generiert ist.

**Wie zuverlässig ist das?**
Das Badge ist ein Hinweis, kein Beweis. Das Modell markiert etwa 1 % echter Fotos und erkennt ungefähr die Hälfte aller AI-Bilder, so wie sie im Web vorkommen. SynthID erkennt die meisten unbearbeiteten Gemini- und ChatGPT-Bilder, Zuschneiden entfernt das Wasserzeichen aber. Viele Plattformen entfernen Metadaten beim Hochladen. Genaue Zahlen (auf Englisch): https://github.com/s-gehring/ai-watermark-addon/blob/main/docs/accuracy.md

**Datenschutz**
Alle Prüfungen laufen lokal im Browser. Kein Bild und keine anderen Daten verlassen den Computer. Es gibt keinen Server und keine Telemetrie. Um die Originaldaten von Bildern anderer Domains zu lesen, lädt das Add-on jedes Bild ein zweites Mal von derselben Adresse.

**Berechtigungen**
Der Zugriff auf alle Websites wird gebraucht, um Bilder auf jeder Seite zu finden und zu prüfen.

**Lizenz**
Der Code steht unter der MIT-Lizenz. Die mitgelieferten Modellgewichte stehen unter CC BY-NC 4.0, weil sie mit OpenFake trainiert wurden. Das Add-on darf deshalb nur nicht-kommerziell genutzt und weitergegeben werden.

Quellcode, Issues und Dokumentation: https://github.com/s-gehring/ai-watermark-addon
