import type { Position } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { haversineM } from '@wander/contracts';
import { lineFromTour, lineStage } from '@wander/regional';
import type { RouteLine } from '@wander/regional';

/** Inserts points so no segment is longer than `stepM`, so short glacier crossings are not skipped. */
function densify(points: Position[], stepM = 40): Position[] {
  const out: Position[] = [];
  points.forEach((point, i) => {
    const next = points[i + 1];
    out.push(point);
    if (next === undefined) return;
    const n = Math.floor(haversineM(point, next) / stepM);
    for (let k = 1; k < n; k += 1) {
      const t = k / n;
      out.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]);
    }
  });
  return out;
}

export interface Preset {
  id: string;
  label: string;
  /** True when the line is drawn for the demo, not a recorded or planned track. */
  synthetic: boolean;
  line: RouteLine;
}

export const PRESETS: Record<string, Preset> = {
  example: {
    id: 'example',
    label: 'Zermatt → Schwarzsee (Beispieltour, Wallis)',
    synthetic: true,
    line: lineFromTour(exampleTour),
  },
  stubai: {
    id: 'stubai',
    label: 'Mutterbergalm → Dresdner Hütte → Schaufelferner (Stubai, Tirol)',
    synthetic: true,
    line: {
      timeZone: 'Europe/Vienna',
      stages: [
        lineStage(
          'stubai-1',
          densify([
            [11.1175, 47.0085],
            [11.1222, 47.0021],
            [11.1270, 46.9965],
            [11.1205, 46.9905],
            [11.1120, 46.9850],
            [11.1050, 46.9815],
          ]),
        ),
      ],
    },
  },
  seiseralm: {
    id: 'seiseralm',
    label: 'Compatsch → Plattkofelhütte (Seiser Alm, Südtirol)',
    synthetic: true,
    line: {
      timeZone: 'Europe/Rome',
      stages: [lineStage('seiseralm-1', densify([[11.6155, 46.5410], [11.6500, 46.5320], [11.6900, 46.5170], [11.7070, 46.5080]]))],
    },
  },
  montblanc: {
    id: 'montblanc',
    label: 'Montenvers → Mer de Glace (Mont-Blanc-Massiv, Frankreich)',
    synthetic: true,
    line: {
      timeZone: 'Europe/Paris',
      stages: [lineStage('montblanc-1', densify([[6.9180, 45.9310], [6.9280, 45.9220], [6.9330, 45.9120]]))],
    },
  },
  berlin: {
    id: 'berlin',
    label: 'Grunewald → Teufelsberg (Berlin, nicht alpin)',
    synthetic: true,
    line: {
      timeZone: 'Europe/Berlin',
      stages: [lineStage('berlin-1', densify([[13.2595, 52.4880], [13.2410, 52.4975], [13.2410, 52.4990]]))],
    },
  },
};
