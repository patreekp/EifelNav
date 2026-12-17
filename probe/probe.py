"""Probe: legge la shared memory di AC EVO mentre giri in free roam.

Uso:  python probe\\probe.py            (Ctrl+C per fermare)
Stampa info statiche e, ogni secondo, posizione/heading del giocatore e delle altre auto.
Salva tutto in probe\\log_<data>.csv per la calibrazione successiva.
"""
import csv
import ctypes as C
import datetime as dt
import math
import msvcrt
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from acevo_shm import Graphics, Physics, Static, open_block, read, s  # noqa: E402


def main():
    print(f"sizeof physics(parz.)={C.sizeof(Physics)} graphics={C.sizeof(Graphics)} static={C.sizeof(Static)}")
    try:
        mg = open_block("Local\\acevo_pmf_graphics", Graphics)
        mp = open_block("Local\\acevo_pmf_physics", Physics)
        ms = open_block("Local\\acevo_pmf_static", Static)
    except OSError as e:
        print("Impossibile aprire la shared memory: il gioco è avviato e sei in pista/free roam?", e)
        return

    st = read(ms, Static)
    print("--- STATIC ---")
    for k in ("sm_version", "ac_evo_version", "session", "session_name", "is_online", "nation",
              "longitude", "latitude", "track", "track_configuration", "track_length_m"):
        v = getattr(st, k)
        print(f"  {k:22} = {s(v) if isinstance(v, bytes) else v}")

    g = read(mg, Graphics)
    print("--- GRAPHICS (controllo allineamento) ---")
    print(f"  driver_name='{s(g.driver_name)}' surname='{s(g.driver_surname)}' car='{s(g.car_model_name)}'")
    print(f"  status={g.status} active_cars={g.active_cars} player_id=({g.player_car_id_a},{g.player_car_id_b})")
    print("  Se i nomi sopra sono leggibili, il layout è corretto.\n")

    path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        f"log_{dt.datetime.now():%Y%m%d_%H%M%S}.csv")
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["t", "slot", "is_player", "id_a", "id_b", "x", "y", "z", "heading", "speed_kmh"])
        marks = 0
        print("Premi M (con la finestra del terminale in primo piano) per segnare un punto noto.\n")
        try:
            while True:
                g = read(mg, Graphics)
                p = read(mp, Physics)
                now = time.time()
                while msvcrt.kbhit():
                    if msvcrt.getwch().lower() == "m":
                        marks += 1
                        w.writerow([f"{now:.2f}", "MARK", marks, "", "", "", "", "", "", ""])
                        print(f"\n>>> PUNTO #{marks} SEGNATO: annota dove ti trovi! <<<\n")
                n = max(int(g.active_cars), 1)
                lines = []
                for i in range(min(n, 60)):
                    x, y, z = g.car_coordinates[i]
                    ida, idb = g.car_ids[i][0], g.car_ids[i][1]
                    me = (ida, idb) == (g.player_car_id_a, g.player_car_id_b)
                    w.writerow([f"{now:.2f}", i, int(me), ida, idb, x, y, z,
                                p.heading if me else "", p.speed_kmh if me else ""])
                    lines.append(f"  [{i:2}]{'*' if me else ' '} x={x:10.2f} y={y:8.2f} z={z:10.2f}")
                fh.flush()
                print(f"{dt.datetime.now():%H:%M:%S} cars={g.active_cars} speed={p.speed_kmh:6.1f} "
                      f"heading={p.heading:+.3f} ({math.degrees(p.heading):+.0f}°) npos={g.npos:.4f}")
                print("\n".join(lines[:8]))
                time.sleep(0.5)
        except KeyboardInterrupt:
            print("Log salvato in", path)


if __name__ == "__main__":
    main()
