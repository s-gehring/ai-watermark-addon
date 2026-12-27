AI Watermark prüft Bilder auf Webseiten auf Anzeichen von AI-Generierung und markiert Treffer mit einem kleinen Badge. Beim Darüberfahren mit der Maus zeigt das Badge, was gefunden wurde.

**Was geprüft wird**
Jedes Bild, dessen kürzere Seite mindestens 200 px misst, durchläuft bis zu drei Prüfungen:

- **Metadaten:** AI-Kennzeichnungen in C2PA-Herkunftsnachweisen, IPTC/XMP und die Generierungsparameter, die verbreitete Bildwerkzeuge in ihre Dateien schreiben.
- **Wasserzeichen:** Unsichtbare Wasserzeichen in den Pixeln und sichtbare Logos, die verbreitete AI-Bildgeneratoren in ihre Bilder einfügen.
- **Modell:** Zwei Bildklassifikatoren, die schätzen, wie wahrscheinlich ein Bild AI-generiert ist.

Videos werden auf die AI-Kennzeichnungen von YouTube, TikTok, Instagram und Facebook, auf AI-Kennzeichnungen in ihren Metadaten und auf sichtbare Logos geprüft und bekommen beim Abspielen einen AI-Score.

**Wie zuverlässig ist das?**
Das Modell markiert weniger als 1 % echter Fotos und erkennt mehr als die Hälfte aller AI-Bilder, so wie sie im Web vorkommen. Wasserzeichen werden in unbearbeiteten Bildern zuverlässig gefunden, Zuschneiden und starke Kompression entfernen sie aber oft. Viele Plattformen entfernen Metadaten beim Hochladen. Genaue Zahlen (auf Englisch): https://github.com/s-gehring/ai-watermark-addon/blob/main/docs/accuracy.md

**Lizenz**
Der Code steht unter der MIT-Lizenz. Die mitgelieferten Modellgewichte stehen unter CC BY-NC 4.0, weil sie mit OpenFake trainiert wurden. Das Add-on darf deshalb nur nicht-kommerziell genutzt und weitergegeben werden.

Quellcode, Issues und Dokumentation: https://github.com/s-gehring/ai-watermark-addon
