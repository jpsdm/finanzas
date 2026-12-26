import AppIntents

/// As frases que a Siri reconhece sem configurar nada. Toda frase precisa do nome do app.
struct FinanzasShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: RegisterExpenseIntent(),
      phrases: [
        "Registrar despesa no \(.applicationName)",
        "Registrar uma despesa no \(.applicationName)",
        "Registre uma despesa no \(.applicationName)",
        "Adicionar despesa no \(.applicationName)",
        "Adicionar um gasto no \(.applicationName)",
        "Anotar gasto no \(.applicationName)",
        "Nova despesa no \(.applicationName)",
      ],
      shortTitle: "Registrar despesa",
      systemImageName: "minus.circle"
    )
    AppShortcut(
      intent: RegisterIncomeIntent(),
      phrases: [
        "Registrar receita no \(.applicationName)",
        "Registrar uma receita no \(.applicationName)",
        "Registre uma receita no \(.applicationName)",
        "Adicionar receita no \(.applicationName)",
        "Nova receita no \(.applicationName)",
      ],
      shortTitle: "Registrar receita",
      systemImageName: "plus.circle"
    )
    AppShortcut(
      intent: BalanceIntent(),
      phrases: [
        "Qual meu saldo no \(.applicationName)",
        "Ver saldo no \(.applicationName)",
        "Quanto eu tenho no \(.applicationName)",
      ],
      shortTitle: "Ver saldo",
      systemImageName: "banknote"
    )
  }
}
