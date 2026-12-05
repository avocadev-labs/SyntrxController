import Foundation

/// One MIDI Identity assignment from Avocado MIDI Hub: a virtual destination named after an instrument that forwards
/// to a physical interface (e.g. "SYNTRX II" -> DOREMiDi).
struct IdentityAssignment: Equatable {
    let virtualUID: Int32
    let interfaceUID: Int32
    /// Instrument id or custom name chosen in the hub, e.g. "syntrx", "db01", "D-THING".
    let instrument: String
}

enum IdentityAssignments {
    private struct Stored: Decodable {
        let virtualUniqueID: Int32
        let interfaceKey: Int32
        let choice: [String: [String: String]]       // {"instrument":{"_0":"syntrx"}} or {"custom":{"_0":"D-THING"}}
    }

    /// Decodes the hub's stored JSON; anything unreadable counts as "no assignments".
    static func parse(_ data: Data) -> [IdentityAssignment] {
        guard let stored = try? JSONDecoder().decode([Stored].self, from: data) else { return [] }
        return stored.map { item in
            IdentityAssignment(virtualUID: item.virtualUniqueID, interfaceUID: item.interfaceKey,
                               instrument: item.choice.values.first?["_0"] ?? "")
        }
    }

    /// Current assignments from the hub's defaults domain (empty when the hub was never used).
    static func load() -> [IdentityAssignment] {
        guard let data = UserDefaults(suiteName: Config.identityDefaultsDomain)?.data(forKey: Config.identityDefaultsKey) else { return [] }
        return parse(data)
    }

    /// The assignment that involves `uid`, as the virtual port or as the physical interface.
    static func covering(_ uid: Int32, in assignments: [IdentityAssignment]) -> IdentityAssignment? {
        assignments.first { $0.virtualUID == uid } ?? assignments.first { $0.interfaceUID == uid }
    }
}
