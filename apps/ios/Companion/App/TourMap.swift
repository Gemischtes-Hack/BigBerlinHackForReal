import MapLibre
import SwiftUI
import WanderCore

/**
 The map, fully offline: a style with the tiles saved for this tour (Map/<tour id> in the
 app, from scripts/map-extract.py), or plain land colour with the route if there are none.
 The app adds the route, hazards, ways and pins itself.
 */
struct TourMap: UIViewRepresentable {
    let tour: StoredTour
    let scene: MapScene

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> MLNMapView {
        let map = MLNMapView(frame: .zero, styleURL: Self.styleURL(for: tour.id))
        map.delegate = context.coordinator
        map.logoView.isHidden = true
        map.compassViewPosition = .topRight
        map.attributionButtonPosition = .bottomLeft
        map.allowsRotating = false
        map.allowsTilting = false
        map.minimumZoomLevel = 8
        map.maximumZoomLevel = 17
        context.coordinator.map = map
        context.coordinator.tour = tour
        context.coordinator.scene = scene
        return map
    }

    func updateUIView(_ map: MLNMapView, context: Context) {
        if context.coordinator.tour?.id != tour.id {
            // another tour: its own map pack; the layers are added again once it has loaded
            context.coordinator.reset()
            map.styleURL = Self.styleURL(for: tour.id)
        }
        context.coordinator.tour = tour
        context.coordinator.scene = scene
        context.coordinator.apply()
    }

    /** Bundled style with the placeholders turned into file URLs, or a blank one. */
    static func styleURL(for tourId: String) -> URL {
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("style-\(tourId).json")
        if let dir = Bundle.main.url(forResource: tourId, withExtension: nil, subdirectory: "Map"),
           var json = try? String(contentsOf: dir.appendingPathComponent("style.json"), encoding: .utf8) {
            json = json.replacingOccurrences(of: "{{BASEMAP}}", with: dir.appendingPathComponent("basemap.pmtiles").absoluteString)
                .replacingOccurrences(of: "{{DEM}}", with: dir.appendingPathComponent("dem.pmtiles").absoluteString)
                .replacingOccurrences(of: "{{GLYPHS}}", with: dir.appendingPathComponent("fonts").absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
            try? json.write(to: out, atomically: true, encoding: .utf8)
            return out
        }
        let blank = ##"{"version":8,"sources":{},"layers":[{"id":"land","type":"background","paint":{"background-color":"#E8EBDE"}}]}"##
        try? blank.write(to: out, atomically: true, encoding: .utf8)
        return out
    }

    final class Coordinator: NSObject, MLNMapViewDelegate {
        weak var map: MLNMapView?
        var tour: StoredTour?
        var scene: MapScene?
        private var loaded = false
        private var hasGlyphs = false

        func reset() { loaded = false }

        func mapView(_ mapView: MLNMapView, didFinishLoading style: MLNStyle) {
            loaded = true
            hasGlyphs = style.layers.contains { $0 is MLNSymbolStyleLayer }
            guard let tour else { return }
            let route = tour.route.points.map(MapScene.coord)
            // the map pack's style already draws the route and its hazards
            if style.layer(withIdentifier: "route-line") == nil {
                add(style, "route-all", MLNPolylineFeature(coordinates: route, count: UInt(route.count)), color: UIColor(Color.contour), width: 4, dash: nil)
            }
            for kind in ["back", "remaining", "way", "estimated", "caution", "danger"] {
                let src = MLNShapeSource(identifier: "lines-\(kind)", shape: nil)
                style.addSource(src)
                let layer = MLNLineStyleLayer(identifier: "lines-\(kind)", source: src)
                layer.lineCap = NSExpression(forConstantValue: "round")
                layer.lineJoin = NSExpression(forConstantValue: "round")
                switch kind {
                case "remaining": layer.lineColor = NSExpression(forConstantValue: UIColor(Color.route)); layer.lineWidth = NSExpression(forConstantValue: 6)
                case "back", "way": layer.lineColor = NSExpression(forConstantValue: UIColor(Color.route).withAlphaComponent(0.55)); layer.lineWidth = NSExpression(forConstantValue: 5)
                case "estimated":
                    layer.lineColor = NSExpression(forConstantValue: UIColor(Color.caution))
                    layer.lineWidth = NSExpression(forConstantValue: 4)
                    layer.lineDashPattern = NSExpression(forConstantValue: [1.5, 1.5])
                case "caution": layer.lineColor = NSExpression(forConstantValue: UIColor(Color.caution)); layer.lineWidth = NSExpression(forConstantValue: 8)
                default: layer.lineColor = NSExpression(forConstantValue: UIColor(Color.hazard)); layer.lineWidth = NSExpression(forConstantValue: 8)
                }
                style.addLayer(layer)
                if hasGlyphs {
                    let label = MLNSymbolStyleLayer(identifier: "labels-\(kind)", source: src)
                    label.text = NSExpression(forKeyPath: "label")
                    label.symbolPlacement = NSExpression(forConstantValue: "line")
                    label.textFontSize = NSExpression(forConstantValue: 12)
                    label.textColor = NSExpression(forConstantValue: UIColor(Color.ink))
                    label.textHaloColor = NSExpression(forConstantValue: UIColor(Color.panel))
                    label.textHaloWidth = NSExpression(forConstantValue: 1.5)
                    label.textFontNames = NSExpression(forConstantValue: ["Noto Sans Bold"])
                    style.addLayer(label)
                }
            }
            let pins = MLNShapeSource(identifier: "pins", shape: nil)
            style.addSource(pins)
            let dots = MLNCircleStyleLayer(identifier: "pins", source: pins)
            dots.circleRadius = NSExpression(forConstantValue: 8)
            dots.circleColor = NSExpression(forConstantValue: UIColor(Color.caution))
            dots.circleStrokeColor = NSExpression(forConstantValue: UIColor.white)
            dots.circleStrokeWidth = NSExpression(forConstantValue: 2.5)
            style.addLayer(dots)
            if hasGlyphs {
                let names = MLNSymbolStyleLayer(identifier: "pin-names", source: pins)
                names.text = NSExpression(forKeyPath: "name")
                names.textFontSize = NSExpression(forConstantValue: 12)
                names.textOffset = NSExpression(forConstantValue: NSValue(cgVector: CGVector(dx: 0, dy: 1.4)))
                names.textColor = NSExpression(forConstantValue: UIColor(Color.ink))
                names.textHaloColor = NSExpression(forConstantValue: UIColor(Color.panel))
                names.textHaloWidth = NSExpression(forConstantValue: 1.5)
                names.textFontNames = NSExpression(forConstantValue: ["Noto Sans Regular"])
                style.addLayer(names)
            }
            let here = MLNShapeSource(identifier: "here", shape: nil)
            style.addSource(here)
            let halo = MLNCircleStyleLayer(identifier: "here-halo", source: here)
            halo.circleRadius = NSExpression(forConstantValue: 16)
            halo.circleColor = NSExpression(forConstantValue: UIColor(Color.route).withAlphaComponent(0.2))
            style.addLayer(halo)
            let dot = MLNCircleStyleLayer(identifier: "here", source: here)
            dot.circleRadius = NSExpression(forConstantValue: 7)
            dot.circleColor = NSExpression(forConstantValue: UIColor(Color.route))
            dot.circleStrokeColor = NSExpression(forConstantValue: UIColor.white)
            dot.circleStrokeWidth = NSExpression(forConstantValue: 3)
            style.addLayer(dot)
            apply(animated: false)
        }

        private func add(_ style: MLNStyle, _ id: String, _ shape: MLNShape, color: UIColor, width: Double, dash: [Double]?) {
            let src = MLNShapeSource(identifier: id, shape: shape)
            style.addSource(src)
            let layer = MLNLineStyleLayer(identifier: id, source: src)
            layer.lineColor = NSExpression(forConstantValue: color)
            layer.lineWidth = NSExpression(forConstantValue: width)
            layer.lineCap = NSExpression(forConstantValue: "round")
            layer.lineJoin = NSExpression(forConstantValue: "round")
            style.addLayer(layer)
        }

        func apply(animated: Bool = true) {
            guard loaded, let map, let style = map.style, let scene, let tour else { return }
            for kind in ["back", "remaining", "way", "estimated", "caution", "danger"] {
                let features = scene.lines.filter { $0.kind.rawValue == kind && $0.coords.count > 1 }.map { l -> MLNPolylineFeature in
                    let f = MLNPolylineFeature(coordinates: l.coords, count: UInt(l.coords.count))
                    f.attributes = ["label": l.label ?? ""]
                    return f
                }
                (style.source(withIdentifier: "lines-\(kind)") as? MLNShapeSource)?.shape = MLNShapeCollectionFeature(shapes: features)
            }
            let pins = scene.pins.map { p -> MLNPointFeature in
                let f = MLNPointFeature()
                f.coordinate = p.coord
                f.attributes = ["name": p.name, "kind": p.kind]
                return f
            }
            (style.source(withIdentifier: "pins") as? MLNShapeSource)?.shape = MLNShapeCollectionFeature(shapes: pins)
            let here = MLNPointFeature()
            here.coordinate = scene.here
            (style.source(withIdentifier: "here") as? MLNShapeSource)?.shape = here

            let fit = scene.fit.isEmpty ? tour.route.points.map(MapScene.coord) : scene.fit
            let pad = UIEdgeInsets(top: 40, left: 36, bottom: 40, right: 36)
            if fit.count == 1 {
                map.setCenter(fit[0], zoomLevel: 15, animated: animated)
            } else {
                var b = MLNCoordinateBounds(sw: fit[0], ne: fit[0])
                for c in fit {
                    b.sw.latitude = min(b.sw.latitude, c.latitude); b.sw.longitude = min(b.sw.longitude, c.longitude)
                    b.ne.latitude = max(b.ne.latitude, c.latitude); b.ne.longitude = max(b.ne.longitude, c.longitude)
                }
                let cam = map.cameraThatFitsCoordinateBounds(b, edgePadding: pad)
                if cam.altitude < 900 { cam.altitude = 900 }  // two close points: not closer than ~z15
                map.setCamera(cam, withDuration: animated ? 0.6 : 0, animationTimingFunction: CAMediaTimingFunction(name: .easeInEaseOut))
            }
        }
    }
}

/** Height along the route, the part already walked darker, a dot where you are. */
struct ProfileView: View {
    let points: [TourPoint]
    let hereKm: Double

    var body: some View {
        Canvas { ctx, size in
            guard let lo = points.map(\.ele).min(), let hi = points.map(\.ele).max(), let total = points.last?.km, total > 0 else { return }
            let span = max(50, hi - lo)
            func p(_ q: TourPoint) -> CGPoint { CGPoint(x: q.km / total * size.width, y: size.height - 4 - (q.ele - lo) / span * (size.height - 14)) }
            var area = Path()
            area.move(to: CGPoint(x: 0, y: size.height))
            for q in points { area.addLine(to: p(q)) }
            area.addLine(to: CGPoint(x: size.width, y: size.height))
            ctx.fill(area, with: .color(Color.contour.opacity(0.45)))
            var line = Path()
            for (i, q) in points.enumerated() { i == 0 ? line.move(to: p(q)) : line.addLine(to: p(q)) }
            ctx.stroke(line, with: .color(Color.route), lineWidth: 2)
            let x = hereKm / total * size.width
            ctx.fill(Path(CGRect(x: 0, y: 0, width: x, height: size.height)), with: .color(Color.route.opacity(0.08)))
            if let q = points.min(by: { abs($0.km - hereKm) < abs($1.km - hereKm) }) {
                let c = p(q)
                ctx.fill(Path(ellipseIn: CGRect(x: c.x - 6, y: c.y - 6, width: 12, height: 12)), with: .color(.white))
                ctx.fill(Path(ellipseIn: CGRect(x: c.x - 4, y: c.y - 4, width: 8, height: 8)), with: .color(Color.route))
            }
        }
        .overlay(alignment: .topLeading) {
            Text("You are here · km \(String(format: "%.1f", hereKm))").font(.caption2.bold()).foregroundStyle(Color.inkSoft).padding(6)
        }
        .accessibilityLabel("Elevation profile, you are at kilometre \(String(format: "%.1f", hereKm))")
    }
}

/** Now, arrival and sunset on one bar; the reserve green, thin reserve amber, after dark red. */
struct DaylightBar: View {
    let d: MapScene.Daylight

    var body: some View {
        let start = min(d.nowMin, d.sunsetMin) - 30
        let end = max(d.arriveMin, d.sunsetMin) + 30
        let reserve = d.sunsetMin - d.arriveMin
        let tint = reserve < 0 ? Color.hazard : reserve < 60 ? Color.caution : Color.route
        GeometryReader { g in
            let x = { (m: Double) in CGFloat((m - start) / (end - start)) * g.size.width }
            ZStack(alignment: .leading) {
                Capsule().fill(Color.contour.opacity(0.35)).frame(height: 10)
                Capsule().fill(tint.opacity(0.8)).frame(width: max(4, x(d.arriveMin) - x(d.nowMin)), height: 10).offset(x: x(d.nowMin))
                Rectangle().fill(Color.ink).frame(width: 2, height: 22).offset(x: x(d.sunsetMin) - 1)
                mark("now", x(d.nowMin), top: false)
                mark("arrive", x(d.arriveMin), top: true)
                mark("sunset", x(d.sunsetMin), top: false)
            }
            .frame(height: 44)
        }
        .frame(height: 44)
        .accessibilityLabel("Daylight: arrival \(Int(reserve)) minutes before sunset")
    }

    private func mark(_ s: String, _ x: CGFloat, top: Bool) -> some View {
        Text(s).font(.caption2.bold()).foregroundStyle(Color.inkSoft).fixedSize().offset(x: x - 14, y: top ? -16 : 16)
    }
}
