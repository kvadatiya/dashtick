import Capacitor
import UIKit

@objc(DashTickSettingsPlugin)
public class DashTickSettingsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DashTickSettingsPlugin"
    public let jsName = "DashTickSettings"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openNotificationSettings", returnType: CAPPluginReturnPromise)
    ]

    @objc func openNotificationSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("Settings URL unavailable")
                return
            }
            UIApplication.shared.open(url, options: [:]) { _ in
                call.resolve()
            }
        }
    }
}
