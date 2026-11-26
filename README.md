# Kandilli Quake Info

GNOME Shell extension that shows today's earthquakes in Turkey from
[Kandilli Observatory (KOERI)](http://www.koeri.boun.edu.tr/scripts/lst0.asp).

Kandilli Rasathanesi verisiyle bugünkü depremleri üst panelde gösteren GNOME Shell eklentisi.

- Günlük özet: bugünkü deprem sayısı ve en büyük deprem
- En çok deprem olan 10 konum (ilçe düzeyinde)
- ML 4.0 ve üzeri depremlerin listesi
- Panel simgesi günün en büyük depremine göre değişir (ML ≥5, ML ≥6)
- 5 dakikada bir otomatik yenileme

GNOME Shell 45–48.

## Kurulum

```sh
gnome-extensions pack --force .
gnome-extensions install --force kandilli-quake@cyeniyigit.shell-extension.zip
```

Ardından oturumu kapatıp açın ve eklentiyi etkinleştirin.

## Lisans

GPL-2.0-or-later
