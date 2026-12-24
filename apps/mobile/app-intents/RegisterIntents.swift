import AppIntents
internal import ExpoAppIntents

// O Swift só anota o pedido; quem lança é o JavaScript, com as mesmas regras do app (src/siri.ts).
// Por isso a resposta não diz "lançado": entra quando o app abrir.

private func brl(_ value: Double) -> String {
  value.formatted(.currency(code: "BRL").locale(Locale(identifier: "pt_BR")))
}

private func record(_ name: String, description: String, amount: Double, account: String?, category: String?) async {
  var params: [String: AppIntentValue] = ["description": .string(description), "amount": .double(amount)]
  if let account { params["account"] = .string(account) }
  if let category { params["category"] = .string(category) }
  await AppIntentDispatcher.shared.dispatch(name: name, params: params)
}

struct RegisterExpenseIntent: AppIntent {
  static let title: LocalizedStringResource = "Registrar despesa"
  static let description = IntentDescription("Anota uma despesa no finanzas")

  @Parameter(title: "Valor", requestValueDialog: "Qual o valor?")
  var amount: Double

  @Parameter(title: "Descrição", requestValueDialog: "Com o que você gastou?")
  var summary: String

  @Parameter(title: "Conta ou cartão")
  var account: String?

  @Parameter(title: "Categoria")
  var category: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Registrar despesa de \(\.$amount) com \(\.$summary)") {
      \.$account
      \.$category
    }
  }

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard amount > 0 else { throw $amount.needsValueError("O valor precisa ser maior que zero. Qual o valor?") }
    await record("expense", description: summary, amount: amount, account: account, category: category)
    return .result(dialog: "Anotei \(brl(amount)) em \(summary). A despesa entra quando você abrir o finanzas.")
  }
}

struct RegisterIncomeIntent: AppIntent {
  static let title: LocalizedStringResource = "Registrar receita"
  static let description = IntentDescription("Anota uma receita no finanzas")

  @Parameter(title: "Valor", requestValueDialog: "Qual o valor?")
  var amount: Double

  @Parameter(title: "Descrição", requestValueDialog: "De onde veio?")
  var summary: String

  @Parameter(title: "Conta")
  var account: String?

  @Parameter(title: "Categoria")
  var category: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Registrar receita de \(\.$amount) de \(\.$summary)") {
      \.$account
      \.$category
    }
  }

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard amount > 0 else { throw $amount.needsValueError("O valor precisa ser maior que zero. Qual o valor?") }
    await record("income", description: summary, amount: amount, account: account, category: category)
    return .result(dialog: "Anotei \(brl(amount)) de \(summary). A receita entra quando você abrir o finanzas.")
  }
}
