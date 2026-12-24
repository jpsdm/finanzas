import AppIntents
import Foundation

/// O resumo que o app grava em Documents toda vez que os dados mudam (src/siri.ts).
private struct Snapshot: Decodable {
  let balanceCents: Int
  let spentCents: Int
  let at: Double
}

struct BalanceIntent: AppIntent {
  static let title: LocalizedStringResource = "Ver saldo"
  static let description = IntentDescription("Fala o saldo das contas e o gasto do mês no finanzas")
  // saldo é pessoal: com a tela bloqueada, a Siri pede para desbloquear
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @MainActor
  func perform() async throws -> some IntentResult & ReturnsValue<Double> & ProvidesDialog {
    let file = URL.documentsDirectory.appendingPathComponent("resumo.json")
    guard let data = try? Data(contentsOf: file), let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else {
      return .result(value: 0, dialog: "Ainda não tenho o seu saldo. Abra o finanzas uma vez.")
    }
    let locale = Locale(identifier: "pt_BR")
    let money = { (cents: Int) in (Double(cents) / 100).formatted(.currency(code: "BRL").locale(locale)) }
    let when = Date(timeIntervalSince1970: snapshot.at / 1000)
      .formatted(.dateTime.day().month(.wide).hour().minute().locale(locale))
    return .result(
      value: Double(snapshot.balanceCents) / 100,
      dialog: "Seu saldo nas contas é \(money(snapshot.balanceCents)), e o gasto do mês é \(money(snapshot.spentCents)). Atualizado em \(when)."
    )
  }
}
