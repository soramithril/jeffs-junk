// ── SWAP LABELS ON THE PRINTED BIN SHEET (Jake, 2026-12-13) ────────────────
// A swap-out is two jobs, so it prints four sheets: an Office and a Driver copy of the
// old bin's pickup, and the same of the new bin's drop. All four carried the same name,
// address and note, and nobody could tell which went with which. Now every bin sheet
// prints its job number, and a swap's sheets also carry the same "SWAP 20-09" label
// and the number of the job they go with.
//
// The label names only the bin coming OUT. Which bin goes in isn't known until the
// driver has dropped it (Jake, 2026-12-11).

// Which half of a swap this sheet is, or null when the job isn't part of one.
// { half:'out'|'in', binNo:'20-09', partnerId:'40833' }, partnerId '' when the other
// job can't be matched by customer, bin number and day.
// A job can be both halves in its life: dropped as a replacement, then swapped out
// itself. Once its bin is on the ground, the sheet being printed is for the pickup.
async function swapSheetInfo(j, binNum){
  var pickingUp = j.binInstatus === 'dropped' || j.binInstatus === 'pickedup';
  var binNo = pickingUp ? String(binNum || '') : _swapOutBinNo(j);
  if(!pickingUp && !isSwapDrop(j)) return null;
  var day = pickingUp ? j.binPickup : j.binDropoff;
  var partner = null;
  if(j.clientId && binNo && day){
    var r = await db.from('jobs').select('*')
      .eq('client_cid', j.clientId).eq('service', 'Bin Rental')
      .eq(pickingUp ? 'bin_dropoff' : 'bin_pickup', day).neq('job_id', j.id);
    if(r.error) throw r.error;
    partner = r.data.map(dbToJob).find(function(x){
      if(x.status === 'Cancelled') return false;
      return (pickingUp ? _swapOutBinNo(x) : String(binLabel(x.binBid))) === binNo;
    });
  }
  // A pickup is only half of a swap when a replacement is booked for the same day.
  if(pickingUp && !partner) return null;
  return { half: pickingUp ? 'out' : 'in', binNo: binNo, partnerId: partner ? partner.id : '' };
}

// Drawn before the Office/Driver copies are made, so every copy carries it.
// Solid box = the bin coming out, outlined box = the new one going in, so the two
// halves still look different on a black and white printer.
function stampJobAndSwap(page, font, fontBold, j, swap){
  var black = PDFLib.rgb(0, 0, 0), white = PDFLib.rgb(1, 1, 1), H = 792;
  var jobTxt = 'JOB # ' + j.id;
  page.drawText(jobTxt, { x: 19, y: H - 227, size: 14, font: fontBold, color: black });
  if(!swap) return;
  if(swap.partnerId){
    page.drawText('Goes with job ' + swap.partnerId, {
      x: 19 + fontBold.widthOfTextAtSize(jobTxt, 14) + 16, y: H - 227, size: 12, font: fontBold, color: black });
  }
  var out = swap.half === 'out';
  var label = 'SWAP ' + (swap.binNo ? swap.binNo + ' ' : '') + '- ' + (out ? 'PICK UP' : 'NEW BIN IN');
  var boxX = 190, boxW = 228, boxH = 28, size = 15;
  page.drawRectangle({ x: boxX, y: H - 44, width: boxW, height: boxH,
    color: out ? black : white, borderColor: black, borderWidth: 2 });
  page.drawText(label, { x: boxX + (boxW - fontBold.widthOfTextAtSize(label, size)) / 2,
    y: H - 35.5, size: size, font: fontBold, color: out ? white : black });
}
