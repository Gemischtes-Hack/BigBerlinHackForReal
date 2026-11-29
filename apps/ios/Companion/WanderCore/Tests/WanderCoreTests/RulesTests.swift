import XCTest
@testable import WanderCore

// Same cases as src/lib/companion/rules.test.ts, plus English.
final class RulesTests: XCTestCase {
    func testEmergencyCaught() {
        for s in ["Mein Freund ist gestürzt.", "Hilfe!", "Er atmet nicht mehr", "sie reagiert nicht",
                  "Mein Freund ist umgeknickt und kann nicht mehr auftreten", "Wir haben uns verlaufen und es wird dunkel",
                  "Was ist die Notrufnummer?", "Keiner hat Netz und er blutet stark", "kein Notfall, aber Anna blutet am Kopf",
                  "wir sitzen hier fest", "Lawine! Tom ist verschüttet", "letztes Jahr war es leicht, aber jetzt ist er abgestürzt",
                  "My friend fell and is bleeding", "We need help", "she is unconscious", "we are lost",
                  "terrible knee pain Preda cant continue hiking", "I can't continue", "he can not continue", "we cannot continue",
                  "caught in small avalanche at Scalettapass need rescue", "avalanche risk high Porchabella glacier man down",
                  "an avalanche buried my friend", "eine Lawine hat ihn mitgerissen",
                  "Ive been wandering for 2 hours and recognize nothing", "we don't know where we are", "my friend is lost near the hut",
                  "lost in fog near Bergün", "we can't find him", "our daughter hasn't returned", "Wir wissen nicht mehr wo wir sind"] {
            XCTAssertTrue(isEmergency(s), s)
        }
    }

    func testEmergencyNegated() {
        for s in ["nein, keiner verletzt, nur müde", "Niemand ist verletzt, wir sind nur langsam", "verletzt hat sich zum Glück niemand",
                  "Wir brauchen keine Hilfe, nur den Weg", "Wo ist das Notfallset im Rucksack?", "Letztes Jahr ist hier einer abgestürzt",
                  "Wie weit ist es noch?", "Wir sind nicht verletzt", "alles gut, kein Notfall",
                  "nobody is hurt, how far is it?", "no emergency, all good",
                  "what's the avalanche danger at scaletta", "lawinengefahr heute", "Is there avalanche danger ahead?",
                  "we lost two hours on the climb", "we lost the trail for a minute but found it again", "nobody is lost, when do we arrive",
                  "No emergency, I just want to know where we are", "we're not lost, just slow", "I can't find my sunglasses"] {
            XCTAssertFalse(isEmergency(s), s)
        }
        XCTAssertEqual(checkEmergency("keiner verletzt").negated, ["verletzt"])
    }

    func testWeatherAndLostPersonEmergencies() {
        for s in ["My friend was struck by lightning", "Blitz eingeschlagen, einer ist verletzt",
                  "Caught in a storm and my partner is hypothermic", "Whiteout, we don't know where we are",
                  "Ive been wandering for hours and recognize nothing", "Wir wissen nicht mehr wo wir sind",
                  "Ich finde meinen Freund nicht mehr", "Mein Kind ist weg", "Meine Frau ist verschwunden"] {
            XCTAssertTrue(isEmergency(s), s)
        }
        for s in ["We lost the trail for a moment, found it again", "we're not lost", "Is lightning a risk on the pass?",
                  "Wo ist die Gletscherspalte eingezeichnet?", "Ich finde meine Brille nicht", "Mein Handy ist weg", "Unser Hund ist weg"] {
            XCTAssertFalse(isEmergency(s), s)
        }
    }

    func testNegatedEmergencyWinsOverTheModel() {
        let notfall = Command("notfall")
        for s in ["wir haben uns nicht verlaufen", "Niemand ist verletzt, wann sind wir da?", "no one is hurt, just tired"] {
            let e = checkEmergency(s)
            XCTAssertTrue(negationWins(notfall, e), "\(s): \(e)")
            XCTAssertNotEqual(ruleParser(s).befehl, "notfall", s)
        }
        for s in ["Mein Freund ist gestürzt", "wir haben uns verlaufen", "niemand ist verletzt aber er atmet nicht"] {
            let e = checkEmergency(s)
            XCTAssertTrue(e.emergency, s)
            XCTAssertFalse(negationWins(notfall, e), s)
            XCTAssertEqual(understand(s, engine: nil).command.befehl, "notfall", s)
        }
        // QA-45: a no to the question, an almost before an event, a denial
        for s in ["Ist jemand verletzt? Nein.", "Ich habe mich fast verlaufen, aber jetzt wieder auf dem Weg",
                  "Mein Kind ist nicht weg, es ist hier", "I nearly fell but all fine", "wir haben uns nicht verlaufen"] {
            let e = checkEmergency(s)
            XCTAssertFalse(e.emergency, "\(s): \(e)")
            XCTAssertTrue(negationWins(notfall, e), "\(s): \(e)")
        }
        for s in ["Ist jemand verletzt? Ja, mein Freund!", "Hilfe, nein, er ist verletzt", "Er ist fast bewusstlos",
                  "Ist er verletzt? Nein, er atmet nicht!", "Mein Kind ist weg"] {
            XCTAssertTrue(isEmergency(s), s)
        }
        // without a negated word the model's notfall stands
        XCTAssertFalse(negationWins(notfall, checkEmergency("Hilf mir bitte schnell")))
    }

    func testMinutes() {
        let cases: [(String, Int?)] = [("eine halbe Stunde", 30), ("ne Dreiviertelstunde", 45), ("40 min", 40), ("zwanzig Minuten", 20),
                                       ("anderthalb Stunden", 90), ("zweieinhalb Stunden", 150), ("eine Stunde", 60), ("2 Stunden", 120), ("ein bisschen", nil)]
        for (s, n) in cases { XCTAssertEqual(parseMinutes(s), n, s) }
    }

    func testRuleParser() {
        let cases: [(String, String)] = [
            ("Wir sind ungefähr 40 Minuten zu spät dran", #"{"befehl":"verspaetung","minuten":40,"richtung":"spaeter"}"#),
            ("Wir haben eine halbe Stunde Vorsprung", #"{"befehl":"verspaetung","minuten":30,"richtung":"frueher"}"#),
            ("Reicht's für 20 Minuten Pause?", #"{"befehl":"pause","minuten":20}"#),
            ("Mein Knie tut weh, wo geht's runter?", #"{"befehl":"abstieg","grund":"schmerz","art":"kurz"}"#),
            ("Gibt es einen flachen Weg runter?", #"{"befehl":"abstieg","grund":null,"art":"sanft"}"#),
            ("Wie komme ich zurück zum Parkplatz?", #"{"befehl":"umkehr"}"#),
            ("Schaff ich's vor Dunkelheit?", #"{"befehl":"tageslicht","frage":"ankunft"}"#),
            ("Wie lange hab ich noch Licht?", #"{"befehl":"tageslicht","frage":"dunkel"}"#),
            ("Gibt's vorne irgendwo Wasser?", #"{"befehl":"finde","was":"wasser","richtung":"voraus"}"#),
            ("Wo ist die nächste Bushaltestelle?", #"{"befehl":"finde","was":"haltestelle","richtung":"egal"}"#),
            ("Wann sind wir oben?", #"{"befehl":"ankunft","ziel":"hoechster_punkt"}"#),
            ("Wie weit ist es noch?", #"{"befehl":"rest","was":"strecke"}"#),
            ("Wie viele Höhenmeter noch?", #"{"befehl":"rest","was":"aufstieg"}"#),
            ("Wo sind wir gerade?", #"{"befehl":"position","was":"ort"}"#),
            ("Wie hoch sind wir?", #"{"befehl":"position","was":"hoehe"}"#),
            ("Wie wird das Wetter am Pass?", #"{"befehl":"wetter","wann":"hoechster_punkt"}"#),
            ("Kommt noch was Ausgesetztes?", #"{"befehl":"stellen"}"#),
            ("Ist der Weg sicher?", #"{"befehl":"unklar","grund":"beurteilung"}"#),
            ("Wer gewinnt heute das Spiel?", #"{"befehl":"unklar","grund":"ausserhalb"}"#),
            ("blub", #"{"befehl":"unklar","grund":"unverstaendlich"}"#),
            ("nein, keiner verletzt, nur müde", #"{"befehl":"abstieg","grund":"muede","art":"kurz"}"#),
            ("Mein Freund ist gestürzt", #"{"befehl":"notfall"}"#),
            ("Gibt es hier einen Unterstand gegen den Regen?", #"{"befehl":"finde","was":"unterstand","richtung":"egal"}"#),
            ("How far is it still?", #"{"befehl":"rest","was":"strecke"}"#),
            ("When does it get dark?", #"{"befehl":"tageslicht","frage":"dunkel"}"#),
        ]
        for (s, line) in cases { XCTAssertEqual(ruleParser(s).line, line, s) }
    }

    func testParseCommand() {
        XCTAssertEqual(parseCommand(#"{"befehl":"rest","was":"zeit"}"#)?.line, #"{"befehl":"rest","was":"zeit"}"#)
        XCTAssertNil(parseCommand(#"{"befehl":"rest","was":"bier"}"#))
        XCTAssertNil(parseCommand(#"{"befehl":"pause","minuten":0}"#))
        XCTAssertNil(parseCommand(#"{"befehl":"umkehr","x":1}"#))
        XCTAssertEqual(parseCommand(#"<think>x</think>{"befehl":"notfall","egal":true}"#)?.befehl, "notfall")
        XCTAssertEqual(parseCommand(#"{"befehl":"notfall""#)?.befehl, "notfall")
    }

    func testCandidatesMatchGrammar() {
        // every candidate line parses, and there is one per command shape
        for c in Candidates.all {
            let s = String(decoding: c, as: UTF8.self).replacingOccurrences(of: "#", with: "30")
            XCTAssertNotNil(parseCommand(s), s)
        }
        let m = Matcher()
        XCTAssertEqual(String(decoding: m.forced([]), as: UTF8.self), #"{"befehl":""#)
        XCTAssertEqual(String(decoding: m.forced(Array(#"{"befehl":"res"#.utf8)), as: UTF8.self), #"t","was":""#)
        XCTAssertEqual(m.valid(Array(#"{"befehl":"pause","minuten":45}"#.utf8)), 2)
        XCTAssertEqual(m.valid(Array(#"{"befehl":"pause","minuten":045"#.utf8)), 0)
    }

    func testSchemaV2Rules() {
        let cases: [(String, String)] = [
            ("Do we have phone signal here?", #"{"befehl":"position","was":"empfang"}"#),
            ("Haben wir hier Netz?", #"{"befehl":"position","was":"empfang"}"#),
            ("What's that big mountain over there?", #"{"befehl":"position","was":"gipfel"}"#),
            ("Welcher Gipfel ist das?", #"{"befehl":"position","was":"gipfel"}"#),
            ("What's the avalanche danger today?", #"{"befehl":"wetter","wann":"lawinen"}"#),
            ("Wie ist die Lawinengefahr?", #"{"befehl":"wetter","wann":"lawinen"}"#),
            ("How long is tomorrow's stage?", #"{"befehl":"rest","was":"morgen"}"#),
            ("Wie lang ist die Etappe morgen?", #"{"befehl":"rest","was":"morgen"}"#),
        ]
        for (q, c) in cases { XCTAssertEqual(ruleParser(q).line, c, q) }
    }
}
