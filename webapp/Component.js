/**
 * eslint-disable @sap/ui5-jsdocs/no-jsdoc
 */

sap.ui.define([
        "sap/ui/core/UIComponent",
        "sap/ui/Device",
        "zfiori/ztms/inps/app/model/models",
        "sap/ui/model/json/JSONModel",
    ],
    function (UIComponent, Device, models, JSONModel) {
        "use strict";

        return UIComponent.extend("zfiori.ztms.inps.app.Component", {
            metadata: {
                manifest: "json"
            },

            /**
             * The component is initialized by UI5 automatically during the startup of the app and calls the init method once.
             * @public
             * @override
             */
            init: function () {
                // call the base component's init function
                UIComponent.prototype.init.apply(this, arguments);

                var mParams = (this.getComponentData() && this.getComponentData().startupParameters) || {};
                var sRole = (mParams.role && mParams.role[0]) || "PM";   // default = QC user

                this.setModel(new JSONModel({
                    role: sRole,
                    isSupervisor: sRole === "SUP",
                    isPM: sRole === "PM",
                    isQC: sRole !== "SUP" && sRole !== "PM"
                }), "appMode");

                // enable routing
                this.getRouter().initialize();

                // set the device model
                this.setModel(models.createDeviceModel(), "device");
            }
        });
    }
);