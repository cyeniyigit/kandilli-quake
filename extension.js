// Kandilli Quake Info — GNOME 45+ (ES modülü) sürümü.
//
// SPDX-License-Identifier: GPL-2.0-or-later
// GNOME 45'ten itibaren uzantılar `imports.gi` yerine `import` ile yazılmalı;
// eski sürüm GNOME 48'de "import declarations may only appear at top level"
// hatasıyla yüklenmiyordu.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Soup from 'gi://Soup?version=3.0';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// Soup'un async yöntemi Promise döndürsün (await ile kullanılabilsin)
Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');

// Kandilli Rasathanesi son depremler listesi (HTTPS sunulmuyor).
// Sayfa windows-1254 kodlamalı; Türkçe karakterler için öyle çözülür.
const KANDILLI_URL = 'http://www.koeri.boun.edu.tr/scripts/lst0.asp';
const UPDATE_INTERVAL = 5 * 60; // saniye
const MIN_MAGNITUDE = 4.0;
const TOP_COUNT = 10; // en çok deprem olan kaç konum gösterilsin

const ICON_LOW = 'dialog-information-symbolic';  // ML 4-4.9
const ICON_MEDIUM = 'dialog-warning-symbolic';   // ML 5-5.9
const ICON_HIGH = 'emblem-important-symbolic';   // ML ≥6

const KandilliIndicator = GObject.registerClass(
class KandilliIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Kandilli Quake Info');

        // Başlangıçta düşük ML ikonu
        this._icon = new St.Icon({
            icon_name: ICON_LOW,
            style_class: 'system-status-icon',
        });
        this.add_child(this._icon);

        this.menu.addMenuItem(new PopupMenu.PopupMenuItem('Yükleniyor...'));

        this._session = new Soup.Session({timeout: 20});
        this._cancellable = new Gio.Cancellable();

        this._refresh();
        this._refreshTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, UPDATE_INTERVAL, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _addRefreshItem() {
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const refreshItem = new PopupMenu.PopupMenuItem('Şimdi Yenile');
        refreshItem.connect('activate', () => this._refresh());
        this.menu.addMenuItem(refreshItem);
    }

    async _refresh() {
        try {
            const message = Soup.Message.new('GET', KANDILLI_URL);
            const bytes = await this._session.send_and_read_async(
                message, GLib.PRIORITY_DEFAULT, this._cancellable);

            // Uzantı bu arada kapatıldıysa menüye dokunma
            if (this._cancellable.is_cancelled())
                return;

            const status = message.get_status();
            if (status !== Soup.Status.OK)
                throw new Error(`HTTP ${status}`);

            let html = new TextDecoder('windows-1254').decode(bytes.get_data());
            html = html.replace(/,/g, '.');

            const quakes = this._parseData(html);

            this.menu.removeAll();

            // Özet: bugünkü toplam ve günün en büyük depremi
            let maxQuake = null;
            for (const q of quakes) {
                if (!maxQuake || q.ml > maxQuake.ml)
                    maxQuake = q;
            }
            if (maxQuake) {
                this._addInfo(`Bugün ${quakes.length} deprem · en büyük ML ${maxQuake.ml.toFixed(1)}`);
                this._addInfo(`   ${maxQuake.saat} – ${maxQuake.yer}`);
            } else {
                this._addInfo('Bugün henüz deprem kaydı yok');
            }

            // En çok deprem olan ilk 10 konum (ilçe düzeyinde)
            const top = this._topLocations(quakes, TOP_COUNT);
            if (top.length > 0) {
                this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(`En çok deprem olan ${top.length} konum`));
                top.forEach((loc, i) => {
                    this._addInfo(`${String(i + 1).padStart(2, ' ')}. ${loc.name} — ${loc.count} deprem, en yüksek ML ${loc.maxMl.toFixed(1)}`);
                });
            }

            // ML ≥ 4 listesi (eski davranış)
            this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(`ML ${MIN_MAGNITUDE.toFixed(1)} ve üzeri`));
            const big = quakes.filter(q => q.ml >= MIN_MAGNITUDE);
            if (big.length === 0) {
                this._addInfo(`${MIN_MAGNITUDE.toFixed(1)} üzeri veri yok`);
            } else {
                big.forEach(q => {
                    this._addInfo(`${q.tarih} ${q.saat} ML:${q.ml.toFixed(1)} - ${q.yer}`);
                });
            }

            // Dinamik ikon ayarla
            const maxML = maxQuake ? maxQuake.ml : 0;

            let iconName = ICON_LOW;
            if (maxML >= 6.0)
                iconName = ICON_HIGH;
            else if (maxML >= 5.0)
                iconName = ICON_MEDIUM;

            this._icon.set_icon_name(iconName);

            this._addRefreshItem();
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            console.error(`Kandilli: veri alınamadı: ${e.message}`);
            this.menu.removeAll();
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem('Veri alınamadı (ERR)'));
            this._addRefreshItem();
        }
    }

    _parseData(html) {
        const results = [];
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm = String(today.getMonth() + 1).padStart(2, '0');
        const dd = String(today.getDate()).padStart(2, '0');
        const todayStr = `${yyyy}.${mm}.${dd}`;

        const preMatch = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
        if (!preMatch)
            return results;

        const lines = preMatch[1].split('\n').map(l => l.trim()).filter(Boolean);

        // Satır: Tarih Saat Enlem Boylam Derinlik MD ML Mw Yer   Çözüm Niteliği
        // Yer ile Çözüm Niteliği arasında en az 2 boşluk var; Yer'in kendi
        // içinde tek boşluk olabilir ("ONIKI ADALAR (EGE DENIZI)").
        const re = /^(\d{4}\.\d{2}\.\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/;

        for (const line of lines) {
            const m = line.match(re);
            if (!m || m[1] !== todayStr)
                continue;

            // Önce ML; yoksa ("-.-") Mw, o da yoksa MD
            let ml = NaN;
            for (const v of [m[7], m[8], m[6]]) {
                ml = parseFloat(v);
                if (!isNaN(ml))
                    break;
            }
            if (isNaN(ml) || ml > 10.0)
                continue;

            const yer = m[9].split(/\s{2,}/)[0].trim();
            results.push({tarih: m[1], saat: m[2], ml, yer});
        }

        return results;
    }

    // "KOY-ILCE (IL)" → "ILCE (IL)", "KOY-(IL)" → "MERKEZ (IL)",
    // "AKDENIZ" / "EGE DENIZI" gibi tek parçalı adlar olduğu gibi kalır.
    _locationKey(yer) {
        const paren = yer.indexOf('(');
        const head = paren >= 0 ? yer.slice(0, paren) : yer;
        const dash = head.indexOf('-');
        if (dash < 0)
            return yer;
        const rest = yer.slice(dash + 1).trim();
        return rest.startsWith('(') ? `MERKEZ ${rest}` : rest;
    }

    _topLocations(quakes, n) {
        const map = new Map();
        for (const q of quakes) {
            const key = this._locationKey(q.yer);
            const e = map.get(key) ?? {name: key, count: 0, maxMl: 0};
            e.count++;
            if (q.ml > e.maxMl)
                e.maxMl = q.ml;
            map.set(key, e);
        }
        return [...map.values()]
            .sort((a, b) => b.count - a.count || b.maxMl - a.maxMl)
            .slice(0, n);
    }

    _addInfo(text) {
        this.menu.addMenuItem(new PopupMenu.PopupMenuItem(text, {reactive: false}));
    }

    destroy() {
        if (this._refreshTimer) {
            GLib.Source.remove(this._refreshTimer);
            this._refreshTimer = null;
        }
        this._cancellable?.cancel();
        this._session?.abort();
        this._session = null;
        super.destroy();
    }
});

export default class KandilliQuakeExtension extends Extension {
    enable() {
        this._indicator = new KandilliIndicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
