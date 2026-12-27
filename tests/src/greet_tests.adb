with AUnit.Assertions; use AUnit.Assertions;
with AUnit.Test_Caller;
with Check_Permissions;
with Greet;

package body Greet_Tests is

    package Caller is new AUnit.Test_Caller (Fixture);

    procedure Test_Message (T : in out Fixture) is
        pragma Unreferenced (T);
    begin
        Assert (Greet.Message ("world") = "Hello, world!", "unexpected greeting");
    end Test_Message;

    procedure Test_Permissions (T : in out Fixture) is
        pragma Unreferenced (T);
    begin
        Check_Permissions;
    end Test_Permissions;

    function Suite return AUnit.Test_Suites.Access_Test_Suite is
        Result : constant AUnit.Test_Suites.Access_Test_Suite := new AUnit.Test_Suites.Test_Suite;
    begin
        Result.Add_Test (Caller.Create ("Greet.Message", Test_Message'Access));
        Result.Add_Test (Caller.Create ("Startup permissions", Test_Permissions'Access));
        return Result;
    end Suite;

end Greet_Tests;
