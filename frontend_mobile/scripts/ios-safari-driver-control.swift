import UIKit
import SafariServices

// A separate simulator-only toolchain control. It never links ChemistTasker or
// accesses app data, accounts, permissions, the API, or production services.
@main
final class DriverControlApp: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = DriverControlViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class DriverControlViewController: UIViewController, SFSafariViewControllerDelegate {
    private let status = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        status.text = "Driver browser control ready"
        status.textAlignment = .center
        status.numberOfLines = 0
        let open = UIButton(type: .system)
        open.setTitle("Open driver browser", for: .normal)
        open.addTarget(self, action: #selector(openBrowser), for: .touchUpInside)
        let content = UIStackView(arrangedSubviews: [status, open])
        content.axis = .vertical
        content.spacing = 24
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 20),
            content.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -20),
            content.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    @objc private func openBrowser() {
        let browser = SFSafariViewController(url: URL(string: "http://127.0.0.1:8769/safari.html")!)
        browser.delegate = self
        browser.dismissButtonStyle = .done
        present(browser, animated: true)
    }

    func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        status.text = "Driver browser control closed"
    }
}
