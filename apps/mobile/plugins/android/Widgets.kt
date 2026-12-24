package __PACKAGE__

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import __PACKAGE__.R
import java.io.File
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

private const val TOGGLE = "__PACKAGE__.TOGGLE_BALANCE"

private fun open(context: Context, link: String, code: Int): PendingIntent =
  PendingIntent.getActivity(
    context,
    code,
    Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName).apply {
      // como os atalhos: recomeça a tela. Sem isto, o link se perde quando o Android já encerrou o app
      if (link.contains("lancamento")) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    },
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

/** Saldo das contas e gasto do mês, com um botão para esconder os valores. */
class BalanceWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != TOGGLE) return super.onReceive(context, intent)
    val prefs = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
    prefs.edit().putBoolean("hidden", !prefs.getBoolean("hidden", false)).apply()
    refresh(context)
  }

  companion object {
    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      draw(context, manager, manager.getAppWidgetIds(ComponentName(context, BalanceWidget::class.java)))
    }

    private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
      if (ids.isEmpty()) return
      val hidden = context.getSharedPreferences("widgets", Context.MODE_PRIVATE).getBoolean("hidden", false)
      // o mesmo resumo que o app grava a cada mudança (src/snapshot.ts)
      val data = runCatching { JSONObject(File(context.filesDir, "resumo.json").readText()) }.getOrNull()
      val locale = Locale("pt", "BR")
      fun money(key: String) = when {
        data == null -> "—"
        hidden -> "R$ ••••"
        else -> NumberFormat.getCurrencyInstance(locale).format(data.getLong(key) / 100.0)
      }
      val views = RemoteViews(context.packageName, R.layout.widget_balance)
      views.setTextViewText(R.id.balance, money("balanceCents"))
      views.setTextViewText(R.id.spent, "Gasto do mês: ${money("spentCents")}")
      views.setTextViewText(
        R.id.at,
        if (data == null) "Abra o finanzas" else SimpleDateFormat("dd/MM HH:mm", locale).format(Date(data.getLong("at"))),
      )
      views.setImageViewResource(R.id.toggle, if (hidden) R.drawable.widget_eye_off else R.drawable.widget_eye)
      views.setContentDescription(R.id.toggle, if (hidden) "Mostrar valores" else "Ocultar valores")
      val toggle = Intent(context, BalanceWidget::class.java).setAction(TOGGLE)
      views.setOnClickPendingIntent(R.id.toggle, PendingIntent.getBroadcast(context, 0, toggle, PendingIntent.FLAG_IMMUTABLE))
      views.setOnClickPendingIntent(R.id.root, open(context, "finanzas://", 1))
      ids.forEach { manager.updateAppWidget(it, views) }
    }
  }
}

/** Dois botões para lançar sem procurar o app. */
class NewEntryWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val views = RemoteViews(context.packageName, R.layout.widget_new_entry)
    views.setOnClickPendingIntent(R.id.expense, open(context, "finanzas://lancamento?type=expense", 2))
    views.setOnClickPendingIntent(R.id.income, open(context, "finanzas://lancamento?type=income", 3))
    ids.forEach { manager.updateAppWidget(it, views) }
  }
}
