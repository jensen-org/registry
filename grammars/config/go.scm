((call_expression function: (selector_expression) @_reader arguments: (argument_list . (interpreted_string_literal . (interpreted_string_literal_content) @config.key .))) @config.read
  (#any-of? @_reader "os.Getenv" "os.LookupEnv")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((call_expression function: (selector_expression) @_reader arguments: (argument_list . (interpreted_string_literal . (interpreted_string_literal_content) @config.key .))) @config.read
  (#any-of? @_reader "viper.Get" "viper.GetString" "viper.GetInt" "viper.GetBool" "viper.GetDuration" "viper.GetFloat64")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$")
  (#set! config.case "env"))
((call_expression function: (selector_expression) @_setter arguments: (argument_list . (interpreted_string_literal . (interpreted_string_literal_content) @config.defaulted @config.key .)))
  (#eq? @_setter "viper.SetDefault")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$")
  (#set! config.case "env"))
