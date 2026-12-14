/** Mongo $expr: satışta kalan alacak > 0 (iç transfer dahil) */
export function openSaleRemainingMatch() {
  return {
    $expr: {
      $gt: [
        {
          $subtract: [
            { $ifNull: ["$totalRevenue", 0] },
            { $ifNull: ["$paidAmount", 0] },
          ],
        },
        0.0001,
      ],
    },
  };
}

/**
 * Açık alacak + (açılışta fazla tahsilat / eksi bakiye).
 * Alacaklar listesi için — iç transfer (kendi şube) dahil.
 */
export function openReceivableMatch() {
  return {
    $expr: {
      $let: {
        vars: {
          rem: {
            $subtract: [
              { $ifNull: ["$totalRevenue", 0] },
              { $ifNull: ["$paidAmount", 0] },
            ],
          },
        },
        in: {
          $or: [
            { $gt: ["$$rem", 0.0001] },
            {
              $and: [
                { $eq: ["$isOpening", true] },
                { $lt: ["$$rem", -0.0001] },
              ],
            },
          ],
        },
      },
    },
  };
}
