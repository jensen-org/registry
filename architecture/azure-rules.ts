export const ADMIT_ANY = ["azurerm_subscription", "azurerm_management_group", "azurerm_resource_group", "azurerm_virtual_network", "azurerm_subnet", "azurerm_network_interface"];

const SERVICES_LEVEL_3 = [
  "mssql_server", "mssql_managed_instance", "postgresql_flexible_server", "mysql_flexible_server",
  "cosmosdb_account", "mongo_cluster", "redis_cache", "managed_redis", "kusto_cluster",
  "synapse_workspace", "data_factory", "databricks_workspace", "machine_learning_workspace", "cognitive_account", "search_service",
  "batch_account", "container_registry", "container_app_environment", "kubernetes_cluster", "service_plan", "api_management",
  "servicebus_namespace", "eventhub_namespace", "eventgrid_domain", "iothub", "signalr_service", "web_pubsub", "storage_account",
  "key_vault", "app_configuration", "log_analytics_workspace", "recovery_services_vault", "data_protection_backup_vault",
  "automation_account", "netapp_account", "cdn_profile", "cdn_frontdoor_profile", "frontdoor", "traffic_manager_profile", "dns_zone",
  "private_dns_zone", "private_dns_resolver", "lb", "application_gateway", "firewall", "firewall_policy", "bastion_host", "virtual_wan",
  "virtual_hub", "virtual_network_gateway", "express_route_circuit", "network_security_group", "route_table", "stream_analytics_job",
  "logic_app_workflow", "spring_cloud_service", "dev_center", "digital_twins_instance", "healthcare_workspace", "purview_account",
  "monitor_workspace", "virtual_desktop_host_pool", "dashboard_grafana", "vmware_private_cloud", "storage_mover",
];

const SERVICES_LEVEL_4 = ["mssql_elasticpool", "netapp_pool", "eventhub", "servicebus_topic", "cosmosdb_sql_database", "eventgrid_topic"];

export const CONTAINERS: Partial<Record<string, number>> = {
  azurerm_subscription: 1,
  azurerm_management_group: 1,
  azurerm_resource_group: 2,
  azurerm_virtual_network: 3,
  azurerm_subnet: 4,
  azurerm_network_interface: 4,
  ...Object.fromEntries(SERVICES_LEVEL_3.map((name) => [`azurerm_${name}`, 3])),
  ...Object.fromEntries(SERVICES_LEVEL_4.map((name) => [`azurerm_${name}`, 4])),
};

export const MEMBERS: Partial<Record<string, RegExp>> = {
  azurerm_service_plan: /^azurerm_(linux|windows)_(web|function)_app$|^azurerm_(app_service|function_app|logic_app_standard)(_|$)/,
  azurerm_log_analytics_workspace: /^azurerm_sentinel_/,
  azurerm_virtual_network_gateway: /^azurerm_virtual_network_gateway_/,
};

export const VM_TYPES = ["azurerm_linux_virtual_machine", "azurerm_windows_virtual_machine", "azurerm_virtual_machine"];

export const COMPACT = [
  /_role_assignment$/, /_diagnostic_setting$/, /^azurerm_(private_)?dns_.*_record$/, /_rule$/, /_rule_collection/, /_rule_collection_group$/, /_management_lock$/,
  /_association$/, /_assignment$/, /^azurerm_key_vault_(secret|key|certificate)$/, /_route$/, /_peering$/, /_extension$/, /_tag$/,
  /^azurerm_storage_(container|blob|queue|table|share|share_file|share_directory)$/, /_consumer_group$/, /_diagnostic_categories?$/,
  /^azurerm_monitor_(metric_alert|activity_log_alert|scheduled_query_rules_alert.*)$/, /_custom_domain$/, /_virtual_network_rule$/, /_private_endpoint_connection$/,
];

export const ROLE_BY_CATEGORY: Record<string, string[]> = {
  network: ["Network", "Load Balancer", "DNS", "Private DNS", "Private DNS Resolver", "CDN", "Service Networking", "Network Function", "Palo Alto", "NGINX", "Lighthouse"],
  compute: ["Compute", "Container", "Container Apps", "App Service (Web Apps)", "Batch", "Service Fabric", "Service Fabric Managed Clusters", "Spring Cloud",
    "Azure VMware Solution", "Azure Stack HCI", "Desktop Virtualization", "Hybrid Compute", "ArcKubernetes", "Arc Resource Bridge", "Red Hat OpenShift", "Dev Test",
    "Managed DevOps Pools", "System Center Virtual Machine Manager", "Dev Center", "Workloads"],
  storage: ["Storage", "Database", "CosmosDB (DocumentDB)", "Redis", "Managed Redis", "NetApp", "Data Explorer", "Elastic SAN", "Storage Mover", "Mongo Cluster",
    "Oracle", "Azure Managed Lustre File System", "Recovery Services", "DataProtection", "HorizonDB"],
  identity: ["Authorization", "Active Directory Domain Services", "AAD B2C", "Key Vault", "Hardware Security Module", "Trusted Signing", "Attestation", "Confidential Ledger"],
  workload: ["Messaging", "Data Factory", "Synapse", "Stream Analytics", "Machine Learning", "Cognitive Services", "API Management", "Logic App", "IoT Hub", "IoT Central",
    "Databricks", "HDInsight", "Search", "Bot", "Communication", "Digital Twins", "Maps", "Event Grid", "Data Share", "Database Migration", "Purview", "Video Indexer",
    "Fluid Relay", "Healthcare", "Elastic", "Datadog", "Dynatrace", "New Relic", "Qumulo", "Fabric", "PowerBI", "Load Test", "Chaos Studio", "Custom Providers", "Databox Edge"],
};

export const WORDS: Partial<Record<string, string>> = {
  dns: "DNS", sql: "SQL", mssql: "SQL", vm: "VM", ip: "IP", nat: "NAT", ssl: "SSL", tls: "TLS", api: "API", cdn: "CDN", vpn: "VPN", nsg: "NSG", nic: "NIC", ssh: "SSH",
  ad: "AD", b2c: "B2C", iot: "IoT", iothub: "IoT Hub", ai: "AI", ml: "ML", hsm: "HSM", sap: "SAP", nfs: "NFS", smb: "SMB", http: "HTTP", https: "HTTPS", url: "URL",
  os: "OS", db: "DB", cors: "CORS", sas: "SAS", rbac: "RBAC", ddos: "DDoS", waf: "WAF", sku: "SKU", vnet: "VNet", wan: "WAN", kubernetes: "AKS", mysql: "MySQL",
  postgresql: "PostgreSQL", mariadb: "MariaDB", cosmosdb: "Cosmos DB", eventhub: "Event Hub", servicebus: "Service Bus", eventgrid: "Event Grid", netapp: "NetApp",
  signalr: "SignalR", devops: "DevOps", vmware: "VMware", powerbi: "Power BI", lb: "Load balancer", mongo: "Mongo", nginx: "NGINX", hdinsight: "HDInsight", sftp: "SFTP",
  acr: "ACR", aks: "AKS", avs: "AVS", hci: "HCI", frontdoor: "Front Door", pubsub: "PubSub", ase: "ASE", id: "ID", ids: "IDs", jit: "JIT", ntp: "NTP",
  oauth: "OAuth", openid: "OpenID", saml: "SAML", sso: "SSO", ftp: "FTP", ftps: "FTPS", mq: "MQ", amqp: "AMQP", mqtt: "MQTT",
};

export const SERVICE_OVERRIDES: Partial<Record<string, string>> = {
  azurerm_kubernetes_cluster: "AKS cluster",
  azurerm_kubernetes_cluster_node_pool: "AKS node pool",
  azurerm_lb: "Load balancer",
  azurerm_storage_account: "Storage account",
  azurerm_virtual_network: "Virtual network",
  azurerm_service_plan: "App Service plan",
};
