/**
 * Mongoose model side-effect kayıtları.
 * Next/SWC production tree-shake kullanılmayan named import’ları silebildiği için
 * populate ref’leri (Party, Product, …) burada zorunlu yüklenir.
 */
import "./User";
import "./Material";
import "./Product";
import "./Party";
import "./StockMovement";
import "./Purchase";
import "./Sale";
import "./Payment";
import "./RecurringExpense";
import "./ActivityEvent";
import "./MydataProductMap";
import "./MydataMaterialMap";
import "./BranchCiro";
