sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/format/DateFormat",
    "sap/m/MessageToast",
    "sap/ui/core/Fragment",
    "sap/m/MessageBox",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/SelectDialog",
    "sap/m/StandardListItem"

], function (Controller, JSONModel, DateFormat, MessageToast, Fragment, MessageBox, Filter, FilterOperator, SelectDialog, StandardListItem) {
    "use strict";

    return Controller.extend("zfiori.ztms.inps.app.controller.InspectionForm", {

        onInit: function () {
            // payload = header fields + to_inspLabRes[] + to_inspVenRes[], exactly as received
            this.getView().setModel(new JSONModel({ to_inspLabRes: [], to_inspVenRes: [] }), "payload");
            this.getView().setModel(new JSONModel({ supRemarks: "", fmRemarks: "" }), "supModel");

            this.getOwnerComponent().getRouter()
                .getRoute("RouteInspectionForm")
                .attachPatternMatched(this._onRouteMatched, this);
        },

        /* ============ DATA LOADING ============ */

        // reads ONE entity (with $expand) and returns the raw object
        _readEntity: function (sPath, mUrlParams) {
            var oModel = this.getOwnerComponent().getModel();
            return new Promise(function (resolve, reject) {
                oModel.read(sPath, {
                    urlParameters: mUrlParams,
                    success: function (oData) { resolve(oData); },
                    error: reject
                });
            });
        },

        // removes __metadata and the navigation wrappers ({ results } / { __deferred })
        _clean: function (o) {
            var r = {};
            Object.keys(o).forEach(function (k) {
                var v = o[k];
                if (k === "__metadata") { return; }
                if (v && typeof v === "object" && (v.__deferred || Array.isArray(v.results))) { return; }
                r[k] = v;
            });
            return r;
        },

        _loadPayload: function (sInspReq) {
            var oView = this.getView();
            var that = this;

            oView.getModel("payload").setData({ to_inspLabRes: [], to_inspVenRes: [] });
            oView.setBusy(true);
            

            var sExpand = "to_inspLabRes,to_inspVenRes" + (this._isSupPM() ? ",to_inspLabResAll" : "");

            this._readEntity("/inspHead('" + sInspReq + "')", {
                "$expand": sExpand
            })
                .then(function (oData) {
                    var oPayload = that._clean(oData);
                    oPayload.to_inspLabRes = ((oData.to_inspLabRes && oData.to_inspLabRes.results) || [])
                        .map(function (o) {
                            var r = that._clean(o);
                            r.quanRes = that._num(r.quanRes);
                            r.upperVal = that._num(r.upperVal);
                            r.lowerVal = that._num(r.lowerVal);
                            return r;
                        })
                        .sort(function (x, y) { return x.micSeq.localeCompare(y.micSeq); });

                    oPayload.to_inspVenRes = ((oData.to_inspVenRes && oData.to_inspVenRes.results) || [])
                        .map(function (o) {
                            var r = that._clean(o);
                            r.quanRes = that._num(r.quanRes);
                            return r;
                        });

                    // oPayload.to_inspLabRes = ((oData.to_inspLabRes && oData.to_inspLabRes.results) || [])
                    //     .map(function (o) { return that._clean(o); })
                    //     .sort(function (x, y) { return x.micSeq.localeCompare(y.micSeq); });

                    // oPayload.to_inspVenRes = ((oData.to_inspVenRes && oData.to_inspVenRes.results) || [])
                    //     .map(function (o) { return that._clean(o); });
                    oPayload.to_inspLabRes.forEach(function (r) {
                        r.venDev = that._calcVenDev(r, oPayload.to_inspVenRes);
                    });
                    if (that._isSupPM()) { that._setSupPmResults(oData, oPayload); }
                    oView.getModel("payload").setData(oPayload);

                    // prefill supervisor's textarea with the remarks already saved on the request
                    oView.getModel("supModel").setData({
                        supRemarks: oPayload.supRemarks || "",
                        fmRemarks: ""
                    });
                })
                .catch(function (oError) {
                    MessageBox.error("Failed to load inspection data: " + ((oError && oError.message) || ""));
                })
                .finally(function () { oView.setBusy(false); });
        },

        // Edm.Double arrives as a string like "6.6500000000000004E0"; convert to a number
        _num: function (v) {
            if (v === null || v === undefined || String(v).trim() === "") { return v; }
            var n = Number(v);
            return isNaN(n) ? v : Number(n.toFixed(2));   // up to 2 decimals: 6.65, 500, 42.5, 0.15
        },
        _isSupPM: function () {
            var oMode = this.getOwnerComponent().getModel("appMode");
            return !!(oMode.getProperty("/isSupervisor") || oMode.getProperty("/isPM"));
        },

        // SUP / PM only: shape to_inspLabResAll exactly like to_inspLabRes
        _setSupPmResults: function (oData, oPayload) {
            var that = this;
            oPayload.to_inspLabResAll = ((oData.to_inspLabResAll && oData.to_inspLabResAll.results) || [])
                .map(function (o) {
                    var r = that._clean(o);
                    r.quanRes = that._num(r.quanRes);
                    r.upperVal = that._num(r.upperVal);
                    r.lowerVal = that._num(r.lowerVal);
                    return r;
                })
                .sort(function (x, y) { return x.micSeq.localeCompare(y.micSeq); });

            oPayload.to_inspLabResAll.forEach(function (r) {
                r.venDev = that._calcVenDev(r, oPayload.to_inspVenRes);
            });
        },

        // SUP / PM only: load the results table fragment once and put it in the page
        _loadSupPmResultsTable: function () {
            if (!this._isSupPM()) { return; }
            if (!this._pSupPmTable) {
                this._pSupPmTable = Fragment.load({
                    id: this.getView().getId(),
                    name: "zfiori.ztms.inps.app.fragments.InspectionResultsSupPM",
                    controller: this
                }).then(function (oTable) {
                    this.byId("supPmResultsBox").addItem(oTable);
                    return oTable;
                }.bind(this));
            }
            return this._pSupPmTable;
        },

        _onRouteMatched: function (oEvent) {
            var sInspReq = oEvent.getParameter("arguments").inspReq;
            this._sInspReq = sInspReq;

            this.getView().bindElement({ path: "/inspHead('" + sInspReq + "')" });
            this.getView().getModel("supModel").setData({ supRemarks: "", fmRemarks: "" });
            
            this._loadSupPmResultsTable();
            this._loadPayload(sInspReq);
        },
        
        formatVendor: function (sMicCode) {
            var aVen = this.getView().getModel("payload").getProperty("/to_inspVenRes") || [];
            var sCode = String(sMicCode || "").trim().toUpperCase();
            var aVals = [];

            aVen.forEach(function (oVen) {
                if (String(oVen.micCode || "").trim().toUpperCase() === sCode) {
                    aVals.push(oVen.quanRes);
                }
            });

            return aVals.join(", ");
        },

        // _validateResults: function () {
        //     var oModel = this.getView().getModel("payload");
        //     var aLab = oModel.getProperty("/to_inspLabRes") || [];
        //     var bMissing = false;

        //     aLab.forEach(function (r) {
        //         var bEmpty = r.quanRes === undefined || r.quanRes === null || String(r.quanRes).trim() === "";
        //         r.qcError = bEmpty;      // UI flag only, removed again in _buildSavePayload
        //         if (bEmpty) { bMissing = true; }
        //     });
        //     oModel.refresh(true);

        //     if (bMissing) { MessageToast.show("Please fill all QC Results"); }
        //     return !bMissing;
        // },

        _validateResults: function () {
            var oModel = this.getView().getModel("payload");
            var aLab = oModel.getProperty("/to_inspLabRes") || [];
            var bMissing = false;

            var fEmpty = function (v) {
                return v === undefined || v === null || String(v).trim() === "";
            };

            aLab.forEach(function (r) {
                var bQuan = String(r.quanFlg || "").trim().toUpperCase() === "X";
                r.qcError = bQuan && fEmpty(r.quanRes);      // UI flags only,
                r.qualError = !bQuan && fEmpty(r.qualRes);   // removed in _buildSavePayload
                if (r.qcError || r.qualError) { bMissing = true; }
            });
            oModel.refresh(true);

            if (bMissing) { MessageToast.show("Please fill all QC Results"); }
            return !bMissing;
        },

        /* ============ FORMATTERS ============ */

        formatTime: function (vTime) {
            if (!vTime || vTime.ms === undefined) { return ""; }
            var oFormat = DateFormat.getTimeInstance({ pattern: "HH:mm:ss", UTC: true });
            return oFormat.format(new Date(vTime.ms));
        },

        /* ============ NAVIGATION ============ */

        onNavBack: function () {
            this.getOwnerComponent().getRouter().navTo("RouteInspectionRequest");
        },

        // onQcLiveChange: function (oEvent) {
        //     var oCtx = oEvent.getSource().getBindingContext("payload");
        //     if (oCtx) { oCtx.getModel().setProperty(oCtx.getPath() + "/qcError", false); }
        // },
        onQcLiveChange: function (oEvent) {
            var oCtx = oEvent.getSource().getBindingContext("payload");
            if (!oCtx) { return; }
            var oModel = oCtx.getModel(), sPath = oCtx.getPath();
            oModel.setProperty(sPath + "/qcError", false);
            oModel.setProperty(sPath + "/venDev",
                this._calcVenDev(oCtx.getObject(), oModel.getProperty("/to_inspVenRes"), oEvent.getParameter("value")));
        },

       // Deep structure: header -> to_inspLabRes[] + to_inspVenRes[]
        _buildSavePayload: function () {
            var that = this;
            var oData = this.getView().getModel("payload").getData();
            var oPayload = Object.assign({}, oData);          // header fields as received

            oPayload.action = "";                             // blank = save
            delete oPayload.to_inspLabResAll;

            // oPayload.to_inspLabRes = (oData.to_inspLabRes || []).map(function (r) {
            //     var o = Object.assign({}, r);
            //     delete o.qcError;                             // UI-only flag
            //     o.quanRes = Number(r.quanRes);                // the one modified field
            //     return o;
            // });
            oPayload.to_inspLabRes = (oData.to_inspLabRes || []).map(function (r) {
                var o = Object.assign({}, r);
                delete o.qcError;                                 // UI-only flags
                delete o.qualError;

                if (String(r.quanFlg || "").trim().toUpperCase() === "X") {
                    o.quanRes = String(r.quanRes);                // quantitative row
                    o.qualRes = "";                               // not used
                } else {
                    o.qualRes = r.qualRes || "";                  // qualitative row, code from value help
                    o.quanRes = "0";                                     // not used
                }
                o.venDev = that._calcVenDev(r, oData.to_inspVenRes);   // "O" / "N" / ""
                return o;
            });

            // oPayload.to_inspVenRes = (oData.to_inspVenRes || []).map(function (r) {
            //     return Object.assign({}, r);                  // vendor rows exactly as received
            // });
            oPayload.to_inspVenRes = [];
            return oPayload;
        },
        onSaveInspection: function () {
            this._saveInspection(false);
        },

       
       _saveInspection: function (bSilent) {
            var oView = this.getView();
            var oODataModel = this.getOwnerComponent().getModel();

            // all QC results must be filled
            if (!this._validateResults()) { return Promise.resolve(false); }

            // header + to_inspLabRes + to_inspVenRes, action: ""
            var oPayload = this._buildSavePayload();

            return new Promise(function (resolve) {
                oView.setBusy(true);
                oODataModel.create("/inspHead", oPayload, {
                    success: function (oData) {
                        if (this._isProcError(oData)) {
                            oView.setBusy(false);
                            this._showProcError("Save failed", oData);
                            resolve(false);
                            return;
                        }

                        // silent = called from Submit, which keeps the page busy and continues
                        if (bSilent) { resolve(true); return; }

                        MessageToast.show("Inspection saved");

                        var oBinding = oView.getElementBinding();
                        if (oBinding) { oBinding.refresh(true); }

                        this._loadPayload(this._sInspReq);
                        resolve(true);
                    }.bind(this),
                    error: function (oError) {
                        oView.setBusy(false);
                        MessageBox.error(this._getErrorMessage(oError));
                        resolve(false);
                    }.bind(this)
                });
            }.bind(this));
        },
        onSubmitInspection: function () {
            var oView = this.getView();
            var oODataModel = this.getOwnerComponent().getModel();

            // 1) Save first (silent), 2) then submit
            this._saveInspection(true).then(function (bSaved) {
                if (!bSaved) { return; }

                oView.setBusy(true);   // the save callback left it busy on purpose
                oODataModel.create("/inspHead", {
                    action: "S",
                    inspReq: this._sInspReq
                }, {
                    success: function () {
                        oView.setBusy(false);
                        MessageToast.show("Inspection submitted");
                        this.onNavBack();   // list page reloads on route match (see below)
                    }.bind(this),
                    error: function (oError) {
                        oView.setBusy(false);
                        MessageBox.error(this._getErrorMessage(oError));
                    }.bind(this)
                });
            }.bind(this));
        },

        _getErrorMessage: function (oError) {
            try {
                return JSON.parse(oError.responseText).error.message.value;
            } catch (e) {
                return (oError && oError.message) || "Request failed";
            }
        },
        // procStat: "E" = error (adjust if your backend uses other codes)
        _isProcError: function (oData) {
            return !!oData && String(oData.procStat || "").trim().toUpperCase() === "E";
        },

        _showProcError: function (sTitle, oData) {
            MessageBox.error(sTitle, { details: oData.msg || "" });
        },
 
        onApprove: function () {
            this._supervisorAction("A", "Approve", true);
        },

        onReject: function () {
            this._supervisorAction("R", "Reject", true);
        },

        onReturn: function () {
            this._supervisorAction("V", "Return", true);
        },

        onSupRemarksLiveChange: function (oEvent) {
            oEvent.getSource().setValueState("None");
        },
        // PM: accept / reject only (no return)
        onPMAccept: function () {
            this._pmAction("A", "Accept", true);
        },

        onPMReject: function () {
            this._pmAction("R", "Reject", true);
        },
        // sAction: A = accept, R = reject, V = revert
       // sAction: A = accept, R = reject, V = revert
        _supervisorAction: function (sAction, sLabel, bRemarksRequired) {
            var oView = this.getView();
            var oODataModel = this.getOwnerComponent().getModel();
            var oRemarksInput = this.byId("supRemarksInput");
            var sRemarks = (oView.getModel("supModel").getProperty("/supRemarks") || "").trim();
            var that = this;

            if (bRemarksRequired && !sRemarks) {
                oRemarksInput.setValueState("Error");
                oRemarksInput.setValueStateText("Remarks are required to " + sLabel.toLowerCase());
                oRemarksInput.focus();
                MessageToast.show("Please enter Supervisor Remarks");
                return;
            }

            MessageBox.confirm(sLabel + " inspection request " + this._sInspReq + "?", {
                actions: [sLabel, MessageBox.Action.CANCEL],
                emphasizedAction: sLabel,
                onClose: function (sBtn) {
                    if (sBtn !== sLabel) { return; }

                    oView.setBusy(true);
                    oODataModel.create("/inspHead", {
                        inspReq: that._sInspReq,
                        action: sAction,
                        supRemarks: sRemarks
                    }, {
                        success: function (oData) {
                            oView.setBusy(false);
                            if (that._isProcError(oData)) {
                                that._showProcError(sLabel + " failed", oData);
                                return;
                            }
                            var mDone = { A: "approved", R: "rejected", V: "returned" };
                            MessageToast.show("Inspection " + mDone[sAction]);
                            that.onNavBack();   // list reloads on route match
                        },
                        error: function (oError) {
                            oView.setBusy(false);
                            MessageBox.error(that._getErrorMessage(oError));
                        }
                    });
                }
            });
        },

        // sAction: A = accept, R = reject
        _pmAction: function (sAction, sLabel, bRemarksRequired) {
            var oView = this.getView();
            var oODataModel = this.getOwnerComponent().getModel();
            var oRemarksInput = this.byId("fmRemarksInput");
            var sRemarks = (oView.getModel("supModel").getProperty("/fmRemarks") || "").trim();
            var that = this;

            if (bRemarksRequired && !sRemarks) {
                oRemarksInput.setValueState("Error");
                oRemarksInput.setValueStateText("Remarks are required to " + sLabel.toLowerCase());
                oRemarksInput.focus();
                MessageToast.show("Please enter Factory Manager Remarks");
                return;
            }

            MessageBox.confirm(sLabel + " inspection request " + this._sInspReq + "?", {
                actions: [sLabel, MessageBox.Action.CANCEL],
                emphasizedAction: sLabel,
                onClose: function (sBtn) {
                    if (sBtn !== sLabel) { return; }

                    oView.setBusy(true);
                    oODataModel.create("/inspHead", {
                        inspReq: that._sInspReq,
                        action: sAction,
                        fmRemarks: sRemarks
                    }, {
                        success: function (oData) {
                            oView.setBusy(false);
                            if (that._isProcError(oData)) {
                                that._showProcError(sLabel + " failed", oData);
                                return;
                            }
                            var mDone = { A: "accepted", R: "rejected" };
                            MessageToast.show("Inspection " + mDone[sAction]);
                            that.onNavBack();   // list reloads on route match
                        },
                        error: function (oError) {
                            oView.setBusy(false);
                            MessageBox.error(that._getErrorMessage(oError));
                        }
                    });
                }
            });
        },

        onQualValueHelp: function (oEvent) {
            var oCtx = oEvent.getSource().getBindingContext("payload");
            this._sQualPath = oCtx.getPath() + "/qualRes";
            this._sQualMic = oCtx.getProperty("micCode");

            if (!this._oQualDialog) {
                this._oQualDialog = new SelectDialog({
                    title: "Select Value",
                    items: {
                        path: "/qualMICCodeVH",
                        template: new StandardListItem({
                            title: "{code}",
                            description: "{kurztext}"
                        })
                    },
                    search: function (oEvt) {
                        this._filterQualDialog(oEvt.getParameter("value"));
                    }.bind(this),
                    confirm: function (oEvt) {
                        var oItem = oEvt.getParameter("selectedItem");
                        if (!oItem) { return; }
                        var oModel = this.getView().getModel("payload");
                        oModel.setProperty(this._sQualPath, oItem.getTitle());
                        oModel.setProperty(this._sQualPath.replace("/qualRes", "/qualError"), false);
                        var sRow = this._sQualPath.replace("/qualRes", "");
                        oModel.setProperty(sRow + "/venDev",
                            this._calcVenDev(oModel.getProperty(sRow), oModel.getProperty("/to_inspVenRes")));
                    }.bind(this)
                });
                this.getView().addDependent(this._oQualDialog);
            }

            this._oQualDialog.open();
            this._filterQualDialog("");
        },

        _filterQualDialog: function (sSearch) {
            var aFilters = [new Filter("verwmerkm", FilterOperator.EQ, this._sQualMic)];
            if (sSearch) {
                aFilters.push(new Filter({
                    filters: [
                        new Filter("code", FilterOperator.Contains, sSearch),
                        new Filter("kurztext", FilterOperator.Contains, sSearch)
                    ],
                    and: false
                }));
            }
            this._oQualDialog.getBinding("items").filter(new Filter({ filters: aFilters, and: true }));
        },

        // Vendor qualitative result(s) for the row's micCode
        formatVendorQual: function (sMicCode) {
            var aVen = this.getView().getModel("payload").getProperty("/to_inspVenRes") || [];
            var sCode = String(sMicCode || "").trim().toUpperCase();
            return aVen.filter(function (v) {
                return String(v.micCode || "").trim().toUpperCase() === sCode;
            }).map(function (v) { return v.qualRes; }).join(", ");
        },

        // returns "O" (ok), "N" (not ok) or "" (not comparable yet)
        _calcVenDev: function (r, aVen, vQuan) {
            var sCode = String(r.micCode || "").trim().toUpperCase();
            var oVen = (aVen || []).filter(function (v) {
                return String(v.micCode || "").trim().toUpperCase() === sCode;
            })[0];
            if (!oVen) { return ""; }

            var fEmpty = function (v) { return v === undefined || v === null || String(v).trim() === ""; };

            if (String(r.quanFlg || "").trim().toUpperCase() === "X") {
                var vLab = vQuan !== undefined ? vQuan : r.quanRes;
                if (fEmpty(vLab) || fEmpty(oVen.quanRes)) { return ""; }
                var fLab = Number(vLab), fVen = Number(oVen.quanRes), fTol = Number(r.tolerance) || 0;
                var fDev = fVen === 0 ? (fLab === 0 ? 0 : Infinity)
                                    : Math.abs(fLab - fVen) / Math.abs(fVen) * 100;   // % of vendor value
                return fDev <= fTol ? "O" : "N";
            }

            if (fEmpty(r.qualRes) || fEmpty(oVen.qualRes)) { return ""; }
            return String(r.qualRes).trim().toUpperCase() === String(oVen.qualRes).trim().toUpperCase() ? "O" : "N";
        },
    });
});